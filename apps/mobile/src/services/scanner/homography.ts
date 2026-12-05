import type { CardQuad, Point2D } from './types';

/**
 * Validates that 8 corner floats [tl_x, tl_y, tr_x, tr_y, br_x, br_y, bl_x, bl_y]
 * form a convex, reasonably sized, card-like quadrilateral inside the frame.
 */
export function validateQuad(c: ArrayLike<number>): boolean {
  'worklet';
  if (c.length < 8) return false;
  const x0 = c[0]!;
  const y0 = c[1]!;
  const x1 = c[2]!;
  const y1 = c[3]!;
  const x2 = c[4]!;
  const y2 = c[5]!;
  const x3 = c[6]!;
  const y3 = c[7]!;

  // Reject corners wildly outside the frame
  if (
    x0 < -0.2 || x0 > 1.2 || y0 < -0.2 || y0 > 1.2 ||
    x1 < -0.2 || x1 > 1.2 || y1 < -0.2 || y1 > 1.2 ||
    x2 < -0.2 || x2 > 1.2 || y2 < -0.2 || y2 > 1.2 ||
    x3 < -0.2 || x3 > 1.2 || y3 < -0.2 || y3 > 1.2
  ) {
    return false;
  }

  // Clockwise convexity check in image coords (y grows downward -> cross > 0)
  const cross0 = (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1);
  const cross1 = (x2 - x1) * (y3 - y2) - (y2 - y1) * (x3 - x2);
  const cross2 = (x3 - x2) * (y0 - y3) - (y3 - y2) * (x0 - x3);
  const cross3 = (x0 - x3) * (y1 - y0) - (y0 - y3) * (x1 - x0);
  if (cross0 <= 0.0004 || cross1 <= 0.0004 || cross2 <= 0.0004 || cross3 <= 0.0004) {
    return false;
  }

  // Shoelace area (supports far-away cards down to ~14% of frame height)
  const area =
    0.5 *
    Math.abs(
      x0 * y1 - x1 * y0 +
      x1 * y2 - x2 * y1 +
      x2 * y3 - x3 * y2 +
      x3 * y0 - x0 * y3
    );
  if (area < 0.012 || area > 1.15) {
    return false;
  }

  // Edge lengths & aspect sanity (accounting for 3:4 frame + 3D perspective foreshortening)
  const top = Math.hypot(x1 - x0, y1 - y0);
  const bottom = Math.hypot(x2 - x3, y2 - y3);
  const left = Math.hypot(x3 - x0, y3 - y0);
  const right = Math.hypot(x2 - x1, y2 - y1);
  const avgW = (top + bottom) * 0.5;
  const avgH = (left + right) * 0.5;
  if (avgW < 0.07 || avgH < 0.10) return false;

  const ratio = avgW / avgH;
  if (ratio < 0.30 || ratio > 1.55) return false;

  return true;
}

/**
 * Decodes YOLOv8-pose [1, 17, anchors] output (rows: cx, cy, w, h, conf, 4x[x, y, vis])
 * and selects the target trading card using a Gaussian center spotlight + optional
 * spatial hysteresis toward the previously tracked card centroid (prevCx, prevCy).
 *
 * - Single card anywhere in frame: still selected immediately.
 * - Multiple cards (binder/monitor grid): strongly prefers the card closest to center.
 * - Hysteresis prevents ping-ponging between adjacent cards.
 */
export function decodeYoloPoseTopCard(
  detOut: Float32Array,
  detW: number,
  detH: number,
  anchors: number,
  minConf: number,
  prevCx = -1,
  prevCy = -1
): { conf: number; corners: number[] | null; cx: number; cy: number } {
  'worklet';
  const confBase = 4 * anchors;
  let maxConf = 0;
  let bestIdx = -1;
  let bestRank = -1;
  let bestCx = 0.5;
  let bestCy = 0.5;
  const invW = 1.0 / detW;
  const invH = 1.0 / detH;
  const hasPrev = prevCx >= 0 && prevCy >= 0;

  // Sigma = 0.23 in normalized frame coords -> 1.0 at center, ~0.5 at r=0.27, ~0.15 at edges
  const invTwoSigmaSq = 1.0 / (2.0 * 0.23 * 0.23);
  const invTwoStickSq = 1.0 / (2.0 * 0.11 * 0.11);

  for (let i = 0; i < anchors; i++) {
    const conf = detOut[confBase + i]!;
    if (conf > maxConf) maxConf = conf;
    if (conf < minConf) continue;

    const x0 = detOut[5 * anchors + i]! * invW;
    const y0 = detOut[6 * anchors + i]! * invH;
    const x1 = detOut[8 * anchors + i]! * invW;
    const y1 = detOut[9 * anchors + i]! * invH;
    const x2 = detOut[11 * anchors + i]! * invW;
    const y2 = detOut[12 * anchors + i]! * invH;
    const x3 = detOut[14 * anchors + i]! * invW;
    const y3 = detOut[15 * anchors + i]! * invH;

    const cx = (x0 + x1 + x2 + x3) * 0.25;
    const cy = (y0 + y1 + y2 + y3) * 0.25;

    const dx = cx - 0.5;
    const dy = cy - 0.5;
    const centerWeight = Math.exp(-(dx * dx + dy * dy) * invTwoSigmaSq);

    let stickWeight = 1.0;
    if (hasPrev) {
      const pdx = cx - prevCx;
      const pdy = cy - prevCy;
      stickWeight = 1.0 + 0.35 * Math.exp(-(pdx * pdx + pdy * pdy) * invTwoStickSq);
    }

    // Mildly compress confidence above threshold so a 0.96 edge card cannot beat a 0.80 center card
    const confScore = 0.5 + 0.5 * conf;
    const rank = confScore * centerWeight * stickWeight;
    if (rank > bestRank) {
      bestRank = rank;
      bestIdx = i;
      bestCx = cx;
      bestCy = cy;
    }
  }

  if (bestIdx < 0) {
    return { conf: maxConf, corners: null, cx: -1, cy: -1 };
  }

  const corners = [
    detOut[5 * anchors + bestIdx]! * invW,
    detOut[6 * anchors + bestIdx]! * invH,
    detOut[8 * anchors + bestIdx]! * invW,
    detOut[9 * anchors + bestIdx]! * invH,
    detOut[11 * anchors + bestIdx]! * invW,
    detOut[12 * anchors + bestIdx]! * invH,
    detOut[14 * anchors + bestIdx]! * invW,
    detOut[15 * anchors + bestIdx]! * invH,
  ];

  return { conf: detOut[confBase + bestIdx]!, corners, cx: bestCx, cy: bestCy };
}

/**
 * Solves the 3x3 projective homography H mapping canonical flattened card pixel coordinates:
 *   (0, 0) -> (dx0, dy0), (dstW-1, 0) -> (dx1, dy1),
 *   (dstW-1, dstH-1) -> (dx2, dy2), (0, dstH-1) -> (dx3, dy3)
 * Writes 9 entries in row-major order into `outH`. Returns false if singular.
 */
export function solveRectToQuadHomography(
  dstW: number,
  dstH: number,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
  dx2: number,
  dy2: number,
  dx3: number,
  dy3: number,
  outH: Float64Array
): boolean {
  'worklet';
  // Closed-form projective mapping from unit square [0,1]^2 -> quad (x0,y0..x3,y3)
  const sx = dx0 - dx1 + dx2 - dx3;
  const sy = dy0 - dy1 + dy2 - dy3;
  const invW = 1.0 / Math.max(1, dstW - 1);
  const invH = 1.0 / Math.max(1, dstH - 1);

  let a: number;
  let b: number;
  let c: number;
  let d: number;
  let e: number;
  let f: number;
  let g: number;
  let h: number;

  if (Math.abs(sx) < 1e-8 && Math.abs(sy) < 1e-8) {
    // Pure affine case
    a = dx1 - dx0;
    b = dx2 - dx1;
    c = dx0;
    d = dy1 - dy0;
    e = dy2 - dy1;
    f = dy0;
    g = 0;
    h = 0;
  } else {
    const px1 = dx1 - dx2;
    const py1 = dy1 - dy2;
    const px2 = dx3 - dx2;
    const py2 = dy3 - dy2;
    const det = px1 * py2 - px2 * py1;
    if (Math.abs(det) < 1e-9) return false;

    const invDet = 1.0 / det;
    g = (sx * py2 - px2 * sy) * invDet;
    h = (px1 * sy - sx * py1) * invDet;
    a = dx1 - dx0 + g * dx1;
    b = dx3 - dx0 + h * dx3;
    c = dx0;
    d = dy1 - dy0 + g * dy1;
    e = dy3 - dy0 + h * dy3;
    f = dy0;
  }

  // Fold pixel->unit normalization into H so we evaluate directly on integer (u, v)
  outH[0] = a * invW;
  outH[1] = b * invH;
  outH[2] = c;
  outH[3] = d * invW;
  outH[4] = e * invH;
  outH[5] = f;
  outH[6] = g * invW;
  outH[7] = h * invH;
  outH[8] = 1.0;
  return true;
}

/**
 * Perspective-flattens the detected card quad from an upright RGB uint8 frame
 * into a pre-allocated NHWC float32 [0..1] tensor buffer for `embedder.tflite`.
 * Zero heap allocations per call.
 */
export function warpCardToFloat32Rgb(
  srcRgb: Uint8Array,
  srcW: number,
  srcH: number,
  corners01: ArrayLike<number>,
  dstW: number,
  dstH: number,
  outF32: Float32Array,
  scratchH: Float64Array
): boolean {
  'worklet';
  const maxX = srcW - 1;
  const maxY = srcH - 1;

  const ok = solveRectToQuadHomography(
    dstW,
    dstH,
    corners01[0]! * maxX,
    corners01[1]! * maxY,
    corners01[2]! * maxX,
    corners01[3]! * maxY,
    corners01[4]! * maxX,
    corners01[5]! * maxY,
    corners01[6]! * maxX,
    corners01[7]! * maxY,
    scratchH
  );
  if (!ok) return false;

  const h0 = scratchH[0]!;
  const h1 = scratchH[1]!;
  const h2 = scratchH[2]!;
  const h3 = scratchH[3]!;
  const h4 = scratchH[4]!;
  const h5 = scratchH[5]!;
  const h6 = scratchH[6]!;
  const h7 = scratchH[7]!;
  const h8 = scratchH[8]!;

  const inv255 = 1.0 / 255.0;
  const rowStride = srcW * 3;
  let dstIdx = 0;

  for (let v = 0; v < dstH; v++) {
    let numX = h1 * v + h2;
    let numY = h4 * v + h5;
    let den = h7 * v + h8;

    for (let u = 0; u < dstW; u++) {
      const invDen = 1.0 / den;
      let sx = numX * invDen;
      let sy = numY * invDen;

      numX += h0;
      numY += h3;
      den += h6;

      if (sx < 0) sx = 0;
      else if (sx > maxX) sx = maxX;
      if (sy < 0) sy = 0;
      else if (sy > maxY) sy = maxY;

      const x0 = sx | 0;
      const y0 = sy | 0;
      const x1 = x0 < maxX ? x0 + 1 : maxX;
      const y1 = y0 < maxY ? y0 + 1 : maxY;
      const fx = sx - x0;
      const fy = sy - y0;
      const ifx = 1.0 - fx;
      const ify = 1.0 - fy;

      const w00 = ifx * ify * inv255;
      const w10 = fx * ify * inv255;
      const w01 = ifx * fy * inv255;
      const w11 = fx * fy * inv255;

      const i00 = y0 * rowStride + x0 * 3;
      const i10 = y0 * rowStride + x1 * 3;
      const i01 = y1 * rowStride + x0 * 3;
      const i11 = y1 * rowStride + x1 * 3;

      outF32[dstIdx] =
        srcRgb[i00]! * w00 +
        srcRgb[i10]! * w10 +
        srcRgb[i01]! * w01 +
        srcRgb[i11]! * w11;
      outF32[dstIdx + 1] =
        srcRgb[i00 + 1]! * w00 +
        srcRgb[i10 + 1]! * w10 +
        srcRgb[i01 + 1]! * w01 +
        srcRgb[i11 + 1]! * w11;
      outF32[dstIdx + 2] =
        srcRgb[i00 + 2]! * w00 +
        srcRgb[i10 + 2]! * w10 +
        srcRgb[i01 + 2]! * w01 +
        srcRgb[i11 + 2]! * w11;
      dstIdx += 3;
    }
  }

  return true;
}

/**
 * Maps an upright normalized point [0, 1]^2 from the ScaleMode::COVER resizer output
 * back into raw unrotated camera Frame pixel coordinates [0, rawW] x [0, rawH]
 * suitable for `frame.convertFramePointToCameraPoint(...)`.
 */
export function resizerPointToRawFramePoint(
  nx: number,
  ny: number,
  resizerW: number,
  resizerH: number,
  rawW: number,
  rawH: number,
  orientation: string,
  isMirrored: boolean,
  isAndroid: boolean
): Point2D {
  'worklet';
  const isSideways = orientation === 'left' || orientation === 'right';
  const uprightW = isSideways ? rawH : rawW;
  const uprightH = isSideways ? rawW : rawH;

  // 1. Undo ScaleMode::COVER crop from resizer space -> upright frame [0, 1]^2
  const resScale = Math.max(resizerW / uprightW, resizerH / uprightH);
  const resRenW = uprightW * resScale;
  const resRenH = uprightH * resScale;
  const resOffX = (resizerW - resRenW) * 0.5;
  const resOffY = (resizerH - resRenH) * 0.5;
  let ux = (nx * resizerW - resOffX) / resRenW;
  const uy = (ny * resizerH - resOffY) / resRenH;

  if (isMirrored) {
    ux = 1.0 - ux;
  }

  // 2. Undo sensor rotation (Android maps 90° CW -> 'left', 270° CW -> 'right'; iOS is opposite)
  let cwDeg = 0;
  if (orientation === 'down') {
    cwDeg = 180;
  } else if (orientation === 'left') {
    cwDeg = isAndroid ? 90 : 270;
  } else if (orientation === 'right') {
    cwDeg = isAndroid ? 270 : 90;
  }

  let rx = ux;
  let ry = uy;
  if (cwDeg === 90) {
    rx = uy;
    ry = 1.0 - ux;
  } else if (cwDeg === 180) {
    rx = 1.0 - ux;
    ry = 1.0 - uy;
  } else if (cwDeg === 270) {
    rx = 1.0 - uy;
    ry = ux;
  }

  return {
    x: rx * rawW,
    y: ry * rawH,
  };
}

/**
 * Maps a normalized point [0, 1]^2 from the `ScaleMode::COVER` resizer output
 * back through upright camera frame coordinates onto a `<Camera resizeMode="cover" />` screen.
 */
export function mapResizerPointToScreen(
  nx: number,
  ny: number,
  frameUprightW: number,
  frameUprightH: number,
  resizerW: number,
  resizerH: number,
  screenW: number,
  screenH: number
): Point2D {
  const fw = Math.max(1, frameUprightW);
  const fh = Math.max(1, frameUprightH);

  // Inverse of Resizer.comp ScaleMode::COVER: resizer [0,1] -> upright frame [0,1]
  const resScale = Math.max(resizerW / fw, resizerH / fh);
  const resRenW = fw * resScale;
  const resRenH = fh * resScale;
  const resOffX = (resizerW - resRenW) * 0.5;
  const resOffY = (resizerH - resRenH) * 0.5;
  const frameX = (nx * resizerW - resOffX) / resRenW;
  const frameY = (ny * resizerH - resOffY) / resRenH;

  // Forward of <Camera resizeMode="cover" />: upright frame [0,1] -> screen px
  const camScale = Math.max(screenW / fw, screenH / fh);
  const camRenW = fw * camScale;
  const camRenH = fh * camScale;
  const camOffX = (screenW - camRenW) * 0.5;
  const camOffY = (screenH - camRenH) * 0.5;

  return {
    x: frameX * camRenW + camOffX,
    y: frameY * camRenH + camOffY,
  };
}

export function cornersArrayToScreenQuad(
  corners: ArrayLike<number>,
  frameUprightW: number,
  frameUprightH: number,
  resizerW: number,
  resizerH: number,
  screenW: number,
  screenH: number
): CardQuad {
  return [
    mapResizerPointToScreen(corners[0]!, corners[1]!, frameUprightW, frameUprightH, resizerW, resizerH, screenW, screenH),
    mapResizerPointToScreen(corners[2]!, corners[3]!, frameUprightW, frameUprightH, resizerW, resizerH, screenW, screenH),
    mapResizerPointToScreen(corners[4]!, corners[5]!, frameUprightW, frameUprightH, resizerW, resizerH, screenW, screenH),
    mapResizerPointToScreen(corners[6]!, corners[7]!, frameUprightW, frameUprightH, resizerW, resizerH, screenW, screenH),
  ];
}
