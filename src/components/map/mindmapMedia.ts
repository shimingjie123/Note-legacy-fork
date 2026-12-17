export interface MindTopicImagePayload {
  src: string;
  width: number;
  height: number;
}

const MAX_EDGE = 960;
const MAX_PNG_BYTES = 360 * 1024;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read image'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Unable to decode image'));
    image.src = src;
  });
}

/**
 * Reads a user-selected image into a compact PNG/JPEG data URL accepted by the
 * Rust mind-map layout engine and renderer (PNG/JPEG only, <= 960 px edge).
 */
export async function readMindTopicImage(file: File): Promise<MindTopicImagePayload> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) throw new Error('图片尺寸无效');
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    const outWidth = Math.max(1, Math.round(width * scale));
    const outHeight = Math.max(1, Math.round(height * scale));
    const needsResize = scale < 1;
    const withinPngBudget = file.type === 'image/png' && file.size <= MAX_PNG_BYTES && !needsResize;
    if (withinPngBudget) {
      const src = await readAsDataUrl(file);
      if (src.startsWith('data:image/png;base64,')) return { src, width, height };
    }
    const canvas = document.createElement('canvas');
    canvas.width = outWidth;
    canvas.height = outHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法处理图片');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, outWidth, outHeight);
    context.drawImage(image, 0, 0, outWidth, outHeight);
    const keepPng = file.type === 'image/png' && file.size < 180 * 1024;
    const src = keepPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.88);
    return { src, width: outWidth, height: outHeight };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}