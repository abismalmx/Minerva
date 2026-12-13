import { useEffect, useState } from "react";

export function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash);

  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  return hash;
}

export function bookIdFromHash(hash: string): string | null {
  if (!hash.startsWith("#/libro/")) return null;
  const id = hash.slice("#/libro/".length);
  return id ? decodeURIComponent(id) : null;
}
