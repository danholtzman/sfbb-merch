"use client";
import { useCallback, useEffect, useState } from "react";
import type { ArtworkView } from "../../domain/types";
import { catalogRequest } from "../catalog/api";
import { uploadImage } from "./UploadField";
/** Loads the shared artwork gallery and keeps it current after uploads. */
export function useGallery(csrfToken: string) {
 const [items, setItems] = useState<ArtworkView[] | null>(null), [error, setError] = useState<{ message: string } | null>(null);
 const reload = useCallback(async () => { const list = await catalogRequest<ArtworkView[]>(csrfToken, "/api/admin/artwork"); setItems(list); return list; }, [csrfToken]);
 useEffect(() => { let active = true; catalogRequest<ArtworkView[]>(csrfToken, "/api/admin/artwork").then(list => { if (active) setItems(list); }).catch(e => { if (active) setError(e); }); return () => { active = false; }; }, [csrfToken]);
 const upload = useCallback(async (file: File, name?: string) => {
  const artwork = await uploadGalleryArtwork(csrfToken, file, name);
  setItems(current => [artwork, ...(current ?? []).filter(a => a.id !== artwork.id)]);
  return artwork;
 }, [csrfToken]);
 return { items, error, reload, upload, setItems };
}
export function uploadGalleryArtwork(csrfToken: string, file: File, name?: string) {
 return uploadImage<ArtworkView>(csrfToken, "/api/admin/artwork", file, undefined, undefined, name);
}
