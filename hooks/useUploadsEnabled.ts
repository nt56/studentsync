"use client";

import { useEffect, useState } from "react";
import { uploadService } from "@/services/uploadService";

/**
 * Whether this server can accept image uploads (Cloudinary configured).
 * False until the status call answers, and on any error, so upload controls
 * never appear on a server that would reject them.
 */
export function useUploadsEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    uploadService
      .status()
      .then((res) => { if (!cancelled) setEnabled(Boolean(res.data?.enabled)); })
      .catch(() => { if (!cancelled) setEnabled(false); });
    return () => { cancelled = true; };
  }, []);
  return enabled;
}
