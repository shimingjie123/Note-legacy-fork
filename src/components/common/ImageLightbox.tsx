import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useLanguage } from './useLanguage';
import './image-lightbox.css';

interface Props {
  src: string | null;
  alt?: string;
  onClose: () => void;
}

/** Full-screen image viewer opened by clicking an image inside a note. */
export function ImageLightbox({ src, alt = '', onClose }: Props) {
  const t = useLanguage();
  const closeRef = useRef<HTMLButtonElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [displaySize, setDisplaySize] = useState<{ width: number; height: number } | null>(null);

  const fitImage = useCallback(() => {
    const image = imageRef.current;
    if (!image || !image.naturalWidth || !image.naturalHeight) return;
    const availableWidth = Math.max(120, window.innerWidth * 0.94);
    const availableHeight = Math.max(120, window.innerHeight - 112);
    // Fit the viewer area and allow small images to grow so clicking always gives a larger view.
    const scale = Math.min(availableWidth / image.naturalWidth, availableHeight / image.naturalHeight);
    setDisplaySize({
      width: Math.max(1, Math.round(image.naturalWidth * scale)),
      height: Math.max(1, Math.round(image.naturalHeight * scale)),
    });
  }, []);

  useEffect(() => {
    setDisplaySize(null);
  }, [src]);

  useEffect(() => {
    window.addEventListener('resize', fitImage);
    return () => window.removeEventListener('resize', fitImage);
  }, [fitImage]);

  useEffect(() => {
    if (!src) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      const close = onCloseRef.current;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      // The close button is the only focusable control: keep Tab focus inside the modal.
      if (event.key === 'Tab') {
        event.preventDefault();
        closeRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, true);
      if (previousFocus.current?.isConnected) previousFocus.current.focus();
    };
    // Depend on `src` only: an inline `onClose` from the parent must not tear down and restore focus on every render.
  }, [src]);

  if (!src) return null;
  const label = alt.trim() || t('图片预览', 'Image Preview');
  return createPortal(
    <div
      className="ax-image-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onMouseDown={(event) => {
        if (event.button === 0 && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ax-image-lightbox-top">
        {alt.trim() && <span className="ax-image-lightbox-title">{alt}</span>}
        <button ref={closeRef} type="button" className="ax-image-lightbox-close" aria-label={t('关闭图片预览', 'Close image preview')} title={t('关闭 (Esc)', 'Close (Esc)')} onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="ax-image-lightbox-stage" onMouseDown={(event) => { if (event.button === 0 && event.target === event.currentTarget) onClose(); }}>
        <img ref={imageRef} className="ax-image-lightbox-media" src={src} alt={alt} draggable={false} onLoad={fitImage} style={displaySize ? { width: displaySize.width, height: displaySize.height } : undefined} />
      </div>
      <div className="ax-image-lightbox-hint" aria-hidden="true">{t('单击空白处或按 Esc 关闭', 'Click outside or press Esc to close')}</div>
    </div>,
    document.body,
  );
}

export default ImageLightbox;