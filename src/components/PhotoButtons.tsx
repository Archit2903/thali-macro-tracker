import type React from "react";
import { useRef } from "react";
import { Icon } from "./ui";

/**
 * Two ways to add a picture. `capture` makes phones open the camera straight away, so the gallery
 * needs its own input without it. Computers have no camera capture, so they only get the upload button.
 */
export default function PhotoButtons({ onFile, disabled }: { onFile: (f: File | undefined) => void; disabled?: boolean }) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const picked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same photo can be chosen again
    onFile(file);
  };
  return (
    <div className="flex w-full gap-2">
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={picked} />
      <input ref={gallery} type="file" accept="image/*" className="hidden" onChange={picked} />
      <div className="hidden flex-1 pointer-coarse:block">
        <button type="button" className="btn-primary w-full" disabled={disabled} onClick={() => camera.current?.click()}>
          <Icon name="camera" className="h-4 w-4" />Take photo
        </button>
      </div>
      <button type="button" className="btn-outline flex-1" disabled={disabled} onClick={() => gallery.current?.click()}>
        <Icon name="gallery" className="h-4 w-4" />
        <span className="hidden pointer-coarse:inline">Gallery</span><span className="pointer-coarse:hidden">Choose a photo</span>
      </button>
    </div>
  );
}
