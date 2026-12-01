import College, { visibleCollege } from "@/models/College";

/**
 * Checks that every college an event names (host and partners) exists and has
 * not been rejected by an admin. Zod only checks the id format, so without this
 * an event could point at a missing or rejected college and show a blank host.
 *
 * `alreadyLinked` are ids the event already has: they are not re-checked, so a
 * partner added by an accepted collaboration that was rejected later does not
 * block unrelated edits. Pending colleges are allowed (organizers suggest them).
 *
 * Returns an error message, or null when every new id is usable.
 */
export async function checkEventColleges(
  collegeIds: string[],
  alreadyLinked: string[] = [],
): Promise<string | null> {
  const linked = new Set(alreadyLinked);
  const toCheck = [...new Set(collegeIds)].filter((id) => !linked.has(id));
  if (toCheck.length === 0) return null;

  const found = await College.countDocuments({ _id: { $in: toCheck }, ...visibleCollege });
  return found === toCheck.length
    ? null
    : "Choose a college that exists and hasn't been rejected";
}
