"use client";

import { useCallback, useEffect, useState } from "react";
import { readJsonBody } from "@/lib/api-client";
import { isUploadcareClientEnabled } from "@/lib/uploadcare-client";

export type UploadcareAuth = {
  publicKey: string;
  secureSignature: string;
  secureExpire: string;
};

export function useUploadcareAuth() {
  const [auth, setAuth] = useState<UploadcareAuth | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!isUploadcareClientEnabled()) return null;
    setLoading(true);
    try {
      const res = await fetch("/api/uploads/auth", { method: "POST" });
      const data = await readJsonBody(res);
      if (!res.ok || !data || typeof data !== "object") {
        setAuth(null);
        return null;
      }
      const next = data as UploadcareAuth;
      if (!next.publicKey || !next.secureSignature || !next.secureExpire) {
        setAuth(null);
        return null;
      }
      setAuth(next);
      return next;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { auth, loading, refresh };
}