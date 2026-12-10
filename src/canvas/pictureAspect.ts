/** cardId → natural width/height of the picture it shows; resizing keeps this ratio so frames hug the image */
export const pictureAspect = new Map<string, number>()

/** The size a picture takes inside a box when it is scaled to fit without changing its shape. */
export function fitInside(box: { w: number; h: number }, picture: { w: number; h: number }): { width: number; height: number } {
  if (!picture.w || !picture.h) return { width: box.w, height: box.h }
  const scale = Math.min(box.w / picture.w, box.h / picture.h)
  return { width: picture.w * scale, height: picture.h * scale }
}
