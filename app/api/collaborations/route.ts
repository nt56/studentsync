import { NextRequest } from "next/server";
import { connectDB } from "@/lib/db";
import Collaboration from "@/models/Collaboration";
import Event, { liveEvent } from "@/models/Event";
import User from "@/models/User";
import { requireOrganizer } from "@/lib/auth-guard";
import { successResponse, ApiErrors } from "@/lib/api-response";
import { z } from "zod";
import mongoose from "mongoose";
import { sendCollaborationInviteEmail } from "@/lib/email";
import { formatZodErrors } from "@/lib/validators/utils";

interface PopulatedCollaboration {
  _id: mongoose.Types.ObjectId;
  status: string;
  respondedAt?: Date;
  createdAt: Date;
  eventId: { _id: mongoose.Types.ObjectId; title: string; date: Date; venue: string; status: string } | null;
  requesterId: { _id: mongoose.Types.ObjectId; firstName: string; lastName: string; email: string } | null;
  targetOrganizerId: { _id: mongoose.Types.ObjectId; firstName: string; lastName: string; email: string } | null;
}

const sendInviteSchema = z.object({
  eventId: z.string().min(1),
  targetOrganizerId: z.string().min(1),
});

/**
 * GET /api/collaborations
 * List all collaboration invites for the current organizer
 * (both sent and received)
 */
export async function GET() {
  try {
    const authResult = await requireOrganizer();
    if (!authResult.success) return authResult.response;

    await connectDB();

    const mongoId = new mongoose.Types.ObjectId(authResult.mongoUserId!);

    const [received, sent] = await Promise.all([
      Collaboration.find({ targetOrganizerId: mongoId })
        .populate({ path: "eventId", match: liveEvent, select: "title date venue status" })
        .populate("requesterId", "firstName lastName email")
        .sort({ createdAt: -1 })
        .lean<PopulatedCollaboration[]>(),
      Collaboration.find({ requesterId: mongoId })
        .populate({ path: "eventId", match: liveEvent, select: "title date venue status" })
        .populate("targetOrganizerId", "firstName lastName email")
        .sort({ createdAt: -1 })
        .lean<PopulatedCollaboration[]>(),
    ]);

    const formatCollab = (c: PopulatedCollaboration, direction: "received" | "sent") => ({
      id: c._id.toString(),
      direction,
      status: c.status,
      respondedAt: c.respondedAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
      event: c.eventId
        ? {
            id: c.eventId._id.toString(),
            title: c.eventId.title,
            date: c.eventId.date?.toISOString(),
            venue: c.eventId.venue,
            status: c.eventId.status,
          }
        : null,
      requester:
        direction === "received" && c.requesterId
          ? {
              id: c.requesterId._id.toString(),
              name: `${c.requesterId.firstName} ${c.requesterId.lastName}`,
              email: c.requesterId.email,
            }
          : null,
      targetOrganizer:
        direction === "sent" && c.targetOrganizerId
          ? {
              id: c.targetOrganizerId._id.toString(),
              name: `${c.targetOrganizerId.firstName} ${c.targetOrganizerId.lastName}`,
              email: c.targetOrganizerId.email,
            }
          : null,
    });

    return successResponse(
      {
        received: received.map((c) => formatCollab(c, "received")),
        sent: sent.map((c) => formatCollab(c, "sent")),
      },
      "Collaborations retrieved",
    );
  } catch (error) {
    console.error("GET /api/collaborations error:", error);
    return ApiErrors.internalError();
  }
}

/**
 * POST /api/collaborations
 * Send a collaboration invite to another organizer
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await requireOrganizer();
    if (!authResult.success) return authResult.response;

    await connectDB();

    const body = await request.json();
    const { eventId, targetOrganizerId } = sendInviteSchema.parse(body);

    if (!mongoose.Types.ObjectId.isValid(eventId)) {
      return ApiErrors.badRequest("Invalid event ID");
    }
    if (!mongoose.Types.ObjectId.isValid(targetOrganizerId)) {
      return ApiErrors.badRequest("Invalid target organizer ID");
    }

    const requesterId = authResult.mongoUserId!;

    if (requesterId === targetOrganizerId) {
      return ApiErrors.badRequest("Cannot invite yourself");
    }

    // Verify event ownership
    const event = await Event.findOne({ _id: eventId, ...liveEvent }).lean();
    if (!event) return ApiErrors.notFound("Event");
    if (event.organizerId.toString() !== requesterId) {
      return ApiErrors.forbidden();
    }

    // Verify target is an organizer
    const targetUser = await User.findById(targetOrganizerId).lean();
    if (!targetUser || targetUser.role !== "organizer") {
      return ApiErrors.badRequest("Target must be an organizer");
    }

    // Create the invite, or find the one a previous attempt created. The
    // unique {eventId, requesterId, targetOrganizerId} index makes this safe.
    let collab;
    let created = true;
    try {
      collab = await Collaboration.create({
        eventId: new mongoose.Types.ObjectId(eventId),
        requesterId: new mongoose.Types.ObjectId(requesterId),
        targetOrganizerId: new mongoose.Types.ObjectId(targetOrganizerId),
      });
    } catch (err: unknown) {
      if (!(err instanceof Error && "code" in err && err.code === 11000)) throw err;
      created = false;
      collab = await Collaboration.findOne({ eventId, requesterId, targetOrganizerId });
      // Already answered (or removed meanwhile): a real duplicate.
      if (!collab || collab.status !== "pending") {
        return ApiErrors.badRequest("Invite already sent to this organizer");
      }
    }

    // Queue the invite email after the row exists. The dedupe key makes this a
    // no-op when it is already queued, so retrying a request whose email step
    // failed completes it instead of being refused as a duplicate.
    const requester = await User.findById(requesterId)
      .select("firstName lastName")
      .lean<{ firstName: string; lastName?: string }>();
    if (requester && targetUser.email) {
      await sendCollaborationInviteEmail(
        targetUser.email as string,
        `${targetUser.firstName ?? ""} ${targetUser.lastName ?? ""}`.trim(),
        `${requester.firstName} ${requester.lastName ?? ""}`.trim(),
        {
          id: (event as { _id: { toString(): string } })._id.toString(),
          title: (event as { title: string }).title,
          date: (event as { date: Date }).date,
          endDate: event.endDate as Date | undefined,
          timeZone: event.timeZone as string | undefined,
          venue: (event as { venue: string }).venue,
        },
        `collaboration:${collab._id}:invite`,
      );
    }

    return successResponse(
      { id: collab._id.toString(), status: collab.status },
      created ? "Collaboration invite sent" : "Collaboration invite already sent",
      created ? 201 : 200,
    );
  } catch (error) {
    console.error("POST /api/collaborations error:", error);
    if (error instanceof z.ZodError) return ApiErrors.validationError(formatZodErrors(error));
    return ApiErrors.internalError();
  }
}
