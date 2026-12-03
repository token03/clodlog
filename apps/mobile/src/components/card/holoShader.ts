import { Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';

export const HOLO_SHADER_SOURCE = `
uniform shader frontTex;
uniform shader foilTex;
uniform shader etchTex;

uniform float2 resolution;
uniform float2 pointer;
uniform float2 tilt;
uniform float3 cardGlow;
uniform float intensity;
uniform float hasFoilMap;
uniform float hasEtchMap;
uniform float presetId;

float hash21(float2 p) {
  p = fract(p * float2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float2 hash22(float2 p) {
  float n = hash21(p);
  return float2(n, hash21(p + n * 19.31));
}

float3 spectrum(float t) {
  float3 a = float3(0.58, 0.57, 0.60);
  float3 b = float3(0.34, 0.34, 0.32);
  float3 d = float3(0.02, 0.31, 0.64);
  return clamp(a + b * cos(6.28318 * (t + d)), 0.0, 1.0);
}

float3 blendOverlay(float3 base, float3 blend) {
  float3 lo = 2.0 * base * blend;
  float3 hi = 1.0 - 2.0 * (1.0 - base) * (1.0 - blend);
  return mix(lo, hi, step(float3(0.5), base));
}

float3 blendSoftLight(float3 base, float3 blend) {
  return (1.0 - 2.0 * blend) * base * base + 2.0 * blend * base;
}

float3 blendColorDodge(float3 base, float3 blend) {
  return min(float3(1.0), base / max(1.0 - blend * 0.68, float3(0.24)));
}

float3 blendScreen(float3 base, float3 blend) {
  return 1.0 - (1.0 - base) * (1.0 - blend);
}

float3 blendExclusion(float3 a, float3 b) {
  return a + b - 2.0 * a * b;
}

float3 smoothIridescence(float2 uv, float2 t, float etchPhase, float spread) {
  float2 c = uv - float2(0.5);
  float diag = dot(c, float2(0.72, 0.69));

  float d1 = diag - (t.x * 0.54 + t.y * 0.38);
  float d2 = diag + (t.x * 0.44 - t.y * 0.32);
  float sheet1 = exp(-d1 * d1 * 5.2);
  float sheet2 = exp(-d2 * d2 * 6.4);

  float phase1 = diag * spread + t.x * 0.72 + t.y * 0.50 + etchPhase;
  float phase2 = diag * (spread * 1.18) - t.x * 0.58 + t.y * 0.36 + 0.34 - etchPhase * 0.5;

  float3 col1 = spectrum(phase1) * (0.42 + 0.58 * sheet1);
  float3 col2 = spectrum(phase2) * (0.28 + 0.72 * sheet2);
  return mix(col1, blendExclusion(col1, col2 * 0.55), 0.40 * sheet2);
}

float steppedFacet(float x) {
  float tri = 1.0 - abs(fract(x) * 2.0 - 1.0);
  float scaled = tri * 4.5;
  float stepped = floor(scaled) + smoothstep(0.32, 0.68, fract(scaled));
  return clamp(stepped / 4.5, 0.0, 1.0);
}

float3 radiantDiamondLayer(float2 uv, float2 pointer, float2 t, float3 glow) {
  float2 p = uv - float2(0.5);
  float a1 = (p.x * 0.7071 + p.y * 0.7071) * 14.0 + (t.x * 1.05 + t.y * 1.05);
  float a2 = (p.x * 0.7071 - p.y * 0.7071) * 14.0 + (t.x * 1.05 - t.y * 1.05);

  float bar1 = steppedFacet(a1);
  float bar2 = steppedFacet(a2);

  float crossDark = min(bar1, bar2);
  float crossRidge = max(bar1, bar2);
  float diamondVal = clamp(crossDark * 0.68 + crossRidge * 0.34, 0.0, 1.0);

  float2 spotCenter = (pointer - float2(0.5)) * 0.5 + float2(0.5);
  float2 spotDelta = (uv - spotCenter) * float2(1.0, 1.32);
  float spot = exp(-dot(spotDelta, spotDelta) * 2.4);
  float3 radialGlow = mix(glow * 0.72, float3(0.92, 0.94, 0.96), spot);

  float3 facetGrey = float3(diamondVal * 0.78);
  float3 excluded = blendExclusion(radialGlow, facetGrey);
  return clamp(mix(facetGrey * radialGlow * 1.25, excluded, 0.55), 0.0, 1.0);
}

float artWindowMask(float2 uv) {
  float xIn = smoothstep(0.065, 0.085, uv.x) * (1.0 - smoothstep(0.915, 0.935, uv.x));
  float yIn = smoothstep(0.105, 0.125, uv.y) * (1.0 - smoothstep(0.505, 0.525, uv.y));
  return xIn * yIn;
}

float borderMask(float2 uv) {
  float innerX = smoothstep(0.042, 0.055, uv.x) * (1.0 - smoothstep(0.945, 0.958, uv.x));
  float innerY = smoothstep(0.032, 0.044, uv.y) * (1.0 - smoothstep(0.956, 0.968, uv.y));
  return 1.0 - innerX * innerY;
}

float glitterField(float2 uv, float3 H, float density, float threshold) {
  float2 grid = uv * float2(density, density * 1.39);
  float2 cell = floor(grid);
  float2 f = fract(grid) - 0.5;
  float2 rnd = hash22(cell);

  float2 offset = (rnd - 0.5) * 0.56;
  float dist = length(f - offset);
  float dotShape = smoothstep(0.24, 0.02, dist);

  float2 nXY = (hash22(cell + 71.7) - 0.5) * 1.9;
  float3 cellN = normalize(float3(nXY, 0.72));
  float align = max(dot(cellN, H), 0.0);
  float glint = smoothstep(threshold, 0.995, align);
  return dotShape * glint * glint;
}

float cosmosLayer(float2 uv, float2 shift, float density, float size) {
  float2 p = (uv + shift) * float2(density, density * 1.39);
  float2 cell = floor(p);
  float2 f = fract(p) - 0.5;
  float2 rnd = hash22(cell);
  float d = length(f - (rnd - 0.5) * 0.62);
  float orb = smoothstep(size, size * 0.12, d);
  float sparkle = smoothstep(0.52, 0.98, hash21(cell + 19.4));
  return orb * sparkle;
}

half4 main(float2 xy) {
  float2 uv = xy / max(resolution, float2(1.0));
  half4 frontSample = frontTex.eval(xy);
  float alpha = float(frontSample.a);
  if (alpha < 0.01) {
    return half4(0.0);
  }

  float3 base = float3(frontSample.rgb) / max(alpha, 0.001);
  float active = clamp(intensity, 0.0, 1.0);
  float tiltMag = clamp(length(tilt), 0.0, 1.25);
  float pfc = clamp(length((pointer - float2(0.5)) * 2.0), 0.0, 1.0);

  float2 glareDelta = (uv - pointer) * float2(1.0, 1.38);
  float glareDist2 = dot(glareDelta, glareDelta);
  float glareSpot = exp(-glareDist2 * 3.6);
  float glareCore = exp(-glareDist2 * 14.0);

  // 0: Standard Gloss (non-foil)
  if (presetId < 0.5) {
    float3 glareGrad = mix(float3(0.42, 0.43, 0.46), float3(0.84, 0.87, 0.92), glareSpot);
    float3 color = mix(base, blendSoftLight(base, glareGrad), 0.28 * active);
    color += float3(0.04) * glareCore * active;
    color = clamp(color, 0.0, 1.0);
    return half4(color * alpha, alpha);
  }

  float baseLuma = dot(base, float3(0.299, 0.587, 0.114));
  float lumaGuard = 1.0 - baseLuma * 0.42;

  float foil = 0.0;
  if (hasFoilMap > 0.5) {
    float rawFoil = clamp((float(foilTex.eval(xy).r) - 0.095) / 0.80, 0.0, 1.0);
    float liftedFoil = 1.0 - (1.0 - rawFoil) * (1.0 - rawFoil);
    foil = mix(rawFoil, liftedFoil, 0.35);
  } else if (presetId < 1.5 || (presetId >= 2.5 && presetId < 3.5)) {
    foil = max(artWindowMask(uv) * 0.92, borderMask(uv) * 0.65);
  } else if (presetId < 2.5) {
    foil = (1.0 - artWindowMask(uv)) * (1.0 - borderMask(uv) * 0.45) * 0.88;
  } else {
    foil = smoothstep(0.08, 0.70, baseLuma) * 0.86 + 0.12;
  }

  float2 c = uv - float2(0.5);
  float diag = dot(c, float2(0.72, 0.69));
  float sheenCoord = diag - (tilt.x * 0.50 + tilt.y * 0.36);
  float sheenSweep = exp(-sheenCoord * sheenCoord * 5.2);
  float dynBright = 0.72 + pfc * 0.16;
  float3 color = base;

  float3 L = normalize(float3(
    tilt.x * 1.42 - c.x * 0.62,
    tilt.y * 1.42 - c.y * 0.62,
    1.18
  ));
  float3 V = normalize(float3(-c.x * 0.45, -c.y * 0.45, 1.55));
  float3 H = normalize(L + V);

  float2 etchGrad = float2(0.0);
  float etchVal = 0.5;
  float etchPresence = 0.0;
  float etchSpec = 0.0;
  float grooveAniso = 0.0;
  float anisoAlign = 0.0;
  float ridgeRelief = 0.0;
  float raisedRidge = 0.0;
  float stipplePeak = 0.0;
  float bevelLight = 0.70;

  if (presetId >= 3.5 && hasEtchMap > 0.5) {
    float stepPx = resolution.x / 733.0;
    float hC = float(etchTex.eval(xy).r);
    float hL = float(etchTex.eval(xy - float2(stepPx, 0.0)).r);
    float hR = float(etchTex.eval(xy + float2(stepPx, 0.0)).r);
    float hU = float(etchTex.eval(xy - float2(0.0, stepPx)).r);
    float hD = float(etchTex.eval(xy + float2(0.0, stepPx)).r);

    etchGrad = float2(hR - hL, hD - hU) * 0.85;
    float gradMag = length(etchGrad);
    etchVal = hC;
    etchPresence = smoothstep(0.05, 0.28, gradMag);

    float localAvg = (hL + hR + hU + hD) * 0.25;
    ridgeRelief = clamp((hC - localAvg) * 2.5, -1.0, 1.0);
    raisedRidge = smoothstep(0.48, 0.86, hC) * etchPresence;
    stipplePeak = smoothstep(0.18, 0.46, hC - localAvg) * smoothstep(0.58, 0.90, hC);

    if (etchPresence > 0.01) {
      float3 etchN = normalize(float3(-etchGrad.x * 2.5, -etchGrad.y * 2.5, 1.0));
      bevelLight = clamp(dot(etchN, L), 0.0, 1.0);
      float ndh = max(dot(etchN, H), 0.0);
      float ndh2 = ndh * ndh;
      etchSpec = (ndh2 * ndh2 * ndh2) * etchPresence;

      float2 lightDir2 = normalize(tilt + float2(0.14, -0.10));
      anisoAlign = abs(dot(etchGrad / max(gradMag, 0.0001), lightDir2));
      grooveAniso = (anisoAlign * anisoAlign) * etchPresence;
    }
  }

  float etchPhase = dot(etchGrad, float2(0.85, 0.55)) * 0.44 + anisoAlign * 0.20 * etchPresence;
  float sweepBand = 0.16 + 0.84 * max(sheenSweep, glareSpot * 0.78);
  float metallicDarken = 1.0 - (0.18 - 0.12 * sheenSweep) * active;

  if (presetId < 1.5) {
    // 1: SV Holo
    float hCoord = dot(c, float2(0.95, 0.28));
    float hDist = hCoord - (tilt.x * 0.52 + tilt.y * 0.22);
    float hSweep = exp(-hDist * hDist * 5.8);
    float3 holo = spectrum(hCoord * 0.95 + tilt.x * 0.72 + tilt.y * 0.34) * (0.45 + 0.55 * hSweep);

    float3 foilBase = mix(color, color * metallicDarken, foil * 0.46);
    float3 dodged = blendColorDodge(foilBase, holo * dynBright * (0.28 + 0.15 * tiltMag) * active);
    color = mix(color, dodged, foil * 0.82);
    color = mix(color, blendOverlay(color, holo), foil * 0.18 * active);
    color += (0.10 * hSweep + 0.06 * glareSpot) * foil * active * lumaGuard * mix(float3(1.0), holo, 0.45);
  } else if (presetId < 2.5) {
    // 2: Reverse Holo
    float3 silver = float3(0.84, 0.88, 0.94);
    float diagCoord = (dot(c, float2(0.80, -0.60)) - (tilt.x * 0.46 - tilt.y * 0.34)) * 2.6;
    float diagSweep = exp(-diagCoord * diagCoord);
    float3 foilBase = mix(color, color * (0.80 + 0.14 * sheenSweep) + silver * 0.10, 0.56);
    float3 prismHint = spectrum(diag * 0.9 + tilt.x * 0.65);
    float3 sheen = silver * (0.24 * sheenSweep + 0.14 * diagSweep + 0.12 * glareSpot) + prismHint * 0.07 * tiltMag;
    color = mix(color, blendScreen(foilBase, sheen * active * lumaGuard), foil * 0.86);
    color += float3(0.07) * glareCore * foil * active;
  } else if (presetId < 3.5) {
    // 3: Cosmos / Galaxy Holo
    float c1 = cosmosLayer(uv, tilt * 0.045, 9.5, 0.36);
    float c2 = cosmosLayer(uv + float2(0.27, 0.61), tilt * 0.095, 16.0, 0.30);
    float c3 = cosmosLayer(uv + float2(0.73, 0.18), tilt * 0.16, 26.0, 0.24);
    float stars = clamp(c1 * 0.72 + c2 * 0.92 + c3 * 1.15, 0.0, 1.0);

    float waveC = dot(c, float2(0.96, 0.24)) * 0.92 + tilt.x * 0.75 + tilt.y * 0.45;
    float3 rainbow = spectrum(waveC);
    float3 galaxy = rainbow * (0.30 + 0.76 * stars) * dynBright;

    float3 foilBase = mix(color, color * (0.80 + 0.14 * sheenSweep), foil * 0.50);
    float3 dodged = blendColorDodge(foilBase, galaxy * (0.32 + 0.16 * tiltMag) * active);
    color = mix(color, dodged, foil * 0.84);
    color = mix(color, blendOverlay(color, spectrum(waveC + 0.22) * (0.30 + 0.64 * c2)), foil * 0.24 * active);
    color += (c3 * 0.34 + c2 * 0.16) * foil * active * lumaGuard * mix(float3(1.0), spectrum(waveC + 0.42), 0.48);
  } else if (presetId < 4.5) {
    // 4: Sun Pillar — AR / Illustration Rare / Double Rare ex
    float3 rawPillar = smoothIridescence(uv, tilt, etchPhase, 1.02) * dynBright;
    float pillarLuma = dot(rawPillar, float3(0.30, 0.59, 0.11));
    float3 pillar = mix(float3(pillarLuma * 0.90 + 0.08), rawPillar, 0.64);

    // Off-angle metallic darkening strictly inside the foil mask makes matte subjects pop sharply
    float arDarken = 1.0 - (0.24 - 0.18 * sheenSweep) * active;
    float3 foilBase = mix(color, color * arDarken, foil * 0.58);
    float3 dodged = blendColorDodge(foilBase, pillar * (0.25 + 0.14 * tiltMag) * active);
    color = mix(color, dodged, foil * 0.74);
    // Tint bright snow/sky foil slightly so the mask boundary reads cleanly even on white art
    float3 softTint = mix(pillar, float3(0.95, 0.97, 1.0), 0.25);
    color = mix(color, blendOverlay(color, softTint), foil * (0.24 + 0.12 * sheenSweep) * active);

    if (etchPresence > 0.01) {
      float3 grooveHue = mix(float3(0.92, 0.95, 0.99), pillar, 0.55);
      float embossDelta = ridgeRelief * 0.58 + (bevelLight - 0.70) * 0.86 * etchPresence;
      color = mix(color, blendOverlay(color, float3(clamp(0.5 + embossDelta * 0.74, 0.0, 1.0))), etchPresence * 0.62 * active);
      float grooveLight = grooveAniso * sweepBand * 0.20
        + etchSpec * (0.12 + 0.14 * foil) * (0.30 + 0.70 * sweepBand)
        + raisedRidge * sweepBand * 0.07
        + stipplePeak * (0.26 + 0.74 * glareSpot) * 0.22;
      color += grooveHue * grooveLight * active * lumaGuard;
    }

    if (foil > 0.08) {
      float sp = glitterField(uv, H, 108.0, 0.90);
      color += sp * foil * active * lumaGuard * mix(float3(1.0), pillar, 0.48) * 0.24;
    }
    float sweep2Coord = diag + (tilt.x * 0.42 - tilt.y * 0.30);
    float sweep2 = exp(-sweep2Coord * sweep2Coord * 6.0);
    float arSheen = clamp(sheenSweep * 0.85 + sweep2 * 0.45, 0.0, 1.0);
    color += arSheen * foil * active * (0.15 + 0.07 * lumaGuard) * mix(float3(0.95, 0.97, 1.0), pillar, 0.58);
  } else if (presetId < 5.5) {
    // 5: SV Ultra / Special Illustration Rare
    float3 rawPrism = smoothIridescence(uv, tilt, etchPhase, 1.12) * dynBright;
    float prismLuma = dot(rawPrism, float3(0.30, 0.59, 0.11));
    float3 prism = mix(float3(prismLuma * 0.92 + 0.05), rawPrism, 0.86);

    float foilEff = max(foil, etchPresence * 0.20);
    float3 foilBase = mix(color, color * metallicDarken, foilEff * 0.48);
    float3 dodged = blendColorDodge(foilBase, prism * (0.30 + 0.15 * tiltMag) * active);
    color = mix(color, dodged, foilEff * 0.78);
    color = mix(color, blendOverlay(color, prism), foilEff * 0.24 * active);

    if (etchPresence > 0.01) {
      float3 grooveHue = mix(float3(0.92, 0.95, 1.0), prism, 0.78);
      float embossDelta = ridgeRelief * 0.64 + (bevelLight - 0.70) * 0.96 * etchPresence;
      color = mix(color, blendOverlay(color, float3(clamp(0.5 + embossDelta * 0.80, 0.0, 1.0))), etchPresence * 0.76 * active);
      float grooveLight = grooveAniso * sweepBand * 0.26
        + etchSpec * (0.14 + 0.18 * foil) * (0.30 + 0.70 * sweepBand)
        + raisedRidge * sweepBand * 0.09
        + stipplePeak * (0.26 + 0.74 * glareSpot) * 0.28;
      color += grooveHue * grooveLight * active * lumaGuard;
    }

    float glitterMask = max(foil, etchPresence * 0.65);
    if (glitterMask > 0.05) {
      float sp1 = glitterField(uv, H, 92.0, 0.885);
      float sp2 = glitterField(uv + float2(0.37, 0.19) + tilt * 0.012, H, 148.0, 0.90);
      float sparkles = clamp(sp1 + sp2 * 0.80, 0.0, 1.0);
      color += sparkles * glitterMask * active * lumaGuard * mix(float3(1.0), prism, 0.60) * 0.40;
    }
  } else if (presetId < 6.5) {
    // 6: Radiant Rare
    float3 diamond = radiantDiamondLayer(uv, pointer, tilt, cardGlow);
    float diag55 = dot(c, float2(0.574, 0.819));
    float3 pastelSpectrum = mix(float3(0.86), spectrum(diag55 * 1.25 - tilt.x * 1.05 - tilt.y * 0.85 + etchPhase), 0.58);
    float3 radLayer = mix(diamond, blendOverlay(diamond, pastelSpectrum), 0.34) * dynBright;

    float3 foilBase = mix(color, color * metallicDarken, foil * 0.52);
    float3 dodged = blendColorDodge(foilBase, radLayer * (0.30 + 0.16 * tiltMag) * active);
    color = mix(color, dodged, foil * 0.84);
    color = mix(color, blendOverlay(color, diamond), foil * 0.24 * active);

    if (etchPresence > 0.01) {
      float3 grooveHue = mix(pastelSpectrum, diamond, 0.45);
      float embossDelta = ridgeRelief * 0.62 + (bevelLight - 0.70) * 0.92 * etchPresence;
      color = mix(color, blendOverlay(color, float3(clamp(0.5 + embossDelta * 0.76, 0.0, 1.0))), etchPresence * 0.72 * active);
      float grooveLight = grooveAniso * sweepBand * 0.24
        + etchSpec * (0.14 + 0.18 * foil) * (0.30 + 0.70 * sweepBand)
        + raisedRidge * sweepBand * 0.09;
      color += grooveHue * grooveLight * active * lumaGuard;
    }

    if (foil > 0.05) {
      float sp = glitterField(uv, H, 128.0, 0.875);
      color += sp * foil * active * lumaGuard * mix(float3(1.0), cardGlow, 0.32) * 0.42;
    }
  } else if (presetId < 7.5) {
    // 7: Rainbow Etched (Poké Ball / Master Ball reverse + Rainbow Rare)
    float3 fullPrism = spectrum(diag * 1.25 + tilt.x * 0.88 + tilt.y * 0.64 + etchPhase * 1.1);
    float3 prismMix = smoothIridescence(uv, tilt, etchPhase * 1.2, 1.24) * dynBright;

    float3 foilBase = mix(color, color * (0.76 + 0.14 * sheenSweep), foil * 0.60);
    float3 dodged = blendColorDodge(foilBase, prismMix * (0.28 + 0.14 * tiltMag) * active);
    color = mix(color, dodged, foil * 0.78);
    color = mix(color, blendOverlay(color, fullPrism), foil * 0.26 * active);

    float stampedEmblem = (1.0 - smoothstep(0.08, 0.28, etchVal)) * (1.0 - etchPresence) * foil;
    float3 emblemTint = spectrum(diag * 1.5 - tilt.x * 0.95 + 0.44);
    color = mix(color, color * 0.82 + emblemTint * (0.22 + 0.20 * sheenSweep), stampedEmblem * 0.62 * active);

    if (etchPresence > 0.01) {
      float3 grooveHue = mix(float3(0.95), fullPrism, 0.68);
      float embossDelta = ridgeRelief * 0.60 + (bevelLight - 0.70) * 0.90 * etchPresence;
      color = mix(color, blendOverlay(color, float3(clamp(0.5 + embossDelta * 0.76, 0.0, 1.0))), etchPresence * 0.70 * active);
      float grooveLight = grooveAniso * sweepBand * 0.24
        + etchSpec * (0.14 + 0.16 * foil) * (0.30 + 0.70 * sweepBand)
        + raisedRidge * sweepBand * 0.09;
      color += grooveHue * grooveLight * active * lumaGuard;
    }
    if (foil > 0.06) {
      float sp = glitterField(uv + tilt * 0.01, H, 112.0, 0.89);
      color += sp * foil * active * lumaGuard * mix(float3(1.0), fullPrism, 0.50) * 0.30;
    }
  } else if (presetId < 8.5) {
    // 8: ACE SPEC Foil
    float3 irid = smoothIridescence(uv, tilt, etchPhase, 1.05);
    float3 acePink = float3(0.96, 0.22, 0.64);
    float3 aceCyan = float3(0.34, 0.80, 0.98);
    float3 aceShift = mix(acePink, mix(aceCyan, irid, 0.48), 0.24 + 0.44 * sheenSweep) * dynBright;

    float foilEff = max(foil, etchPresence * 0.18);
    float3 foilBase = mix(color, color * metallicDarken, foilEff * 0.48);
    float3 dodged = blendColorDodge(foilBase, aceShift * (0.28 + 0.14 * tiltMag) * active);
    color = mix(color, dodged, foilEff * 0.82);
    color = mix(color, blendOverlay(color, aceShift), foilEff * 0.20 * active);

    if (etchPresence > 0.01) {
      float embossDelta = ridgeRelief * 0.62 + (bevelLight - 0.70) * 0.92 * etchPresence;
      color = mix(color, blendOverlay(color, float3(clamp(0.5 + embossDelta * 0.76, 0.0, 1.0))), etchPresence * 0.72 * active);
      float grooveLight = grooveAniso * sweepBand * 0.24
        + etchSpec * (0.14 + 0.18 * foil) * (0.30 + 0.70 * sweepBand)
        + raisedRidge * sweepBand * 0.09
        + stipplePeak * (0.26 + 0.74 * glareSpot) * 0.26;
      color += aceShift * grooveLight * active * lumaGuard;
    }
    float glitterMask = max(foil, etchPresence * 0.60);
    if (glitterMask > 0.05) {
      float sp1 = glitterField(uv, H, 96.0, 0.885);
      float sp2 = glitterField(uv + float2(0.41, 0.23) + tilt * 0.012, H, 152.0, 0.90);
      color += clamp(sp1 + sp2 * 0.80, 0.0, 1.0) * glitterMask * active * lumaGuard * mix(float3(1.0), acePink, 0.46) * 0.38;
    }
  } else {
    // 9: Gold Hyper Rare / Mega Hyper Rare (burnished 24k metallic contrast + crisp etched relief)
    float conicAngle = atan(c.y, c.x + 0.0001) / 6.28318 + 0.5;
    float3 conicPrism = spectrum(conicAngle * 1.1 + tilt.x * 0.42 + tilt.y * 0.32 + etchPhase * 0.45);

    float goldSweep2Coord = diag + (tilt.x * 0.40 - tilt.y * 0.28);
    float goldSweep2 = exp(-goldSweep2Coord * goldSweep2Coord * 5.2);
    float goldSweep = clamp(sheenSweep * 0.70 + goldSweep2 * 0.35, 0.0, 1.0);
    float3 goldTone = mix(float3(0.84, 0.64, 0.18), float3(0.98, 0.90, 0.64), goldSweep);
    float3 goldPrism = mix(goldTone, conicPrism, 0.14 + 0.10 * pfc) * dynBright;

    float foilEff = max(foil, etchPresence * 0.20);
    // Slight burnish off-angle gives bright gold artwork headroom so details and etch lines never wash out
    float goldBurnish = 1.0 - (0.19 - 0.14 * goldSweep) * active;
    float3 foilBase = mix(color, color * goldBurnish, foilEff * 0.65);
    float3 dodged = blendColorDodge(foilBase, goldPrism * (0.16 + 0.09 * tiltMag) * active * lumaGuard);
    color = mix(color, dodged, foilEff * 0.72);
    color = mix(color, blendSoftLight(color, goldTone), foilEff * 0.26 * active);

    if (etchPresence > 0.01) {
      float embossDelta = ridgeRelief * 0.72 + (bevelLight - 0.68) * 1.05 * etchPresence;
      float3 valley = color * (0.72 + 0.28 * clamp(0.5 + embossDelta, 0.0, 1.0));
      float3 ridged = mix(valley, blendOverlay(valley, float3(clamp(0.5 + embossDelta * 0.78, 0.0, 1.0))), 0.75);
      color = mix(color, ridged, etchPresence * 0.82 * active);

      float grooveLight = grooveAniso * sweepBand * 0.20
        + etchSpec * (0.12 + 0.14 * foil) * (0.30 + 0.70 * sweepBand)
        + raisedRidge * sweepBand * 0.08
        + stipplePeak * (0.26 + 0.74 * glareSpot) * 0.22;
      float3 ridgeColor = mix(float3(1.0, 0.93, 0.72), conicPrism, 0.20);
      color += ridgeColor * grooveLight * active * (1.0 - baseLuma * 0.38);
    }
    float glitterMask = max(foil, etchPresence * 0.68);
    if (glitterMask > 0.05) {
      float sp1 = glitterField(uv - tilt * 0.008, H, 92.0, 0.885);
      float sp2 = glitterField(uv + float2(0.31, 0.47) + tilt * 0.014, H, 155.0, 0.905);
      color += clamp(sp1 + sp2 * 0.82, 0.0, 1.0) * glitterMask * active * lumaGuard * mix(float3(1.0, 0.95, 0.78), conicPrism, 0.20) * 0.36;
    }
  }

  float3 edgeTint = mix(float3(0.38, 0.40, 0.44), cardGlow * 0.30 + float3(0.26), 0.28);
  float3 glareColor = mix(edgeTint, float3(0.88, 0.91, 0.96), glareSpot);
  color = mix(color, blendSoftLight(color, glareColor), (0.16 + 0.12 * pfc) * active);
  color += float3(0.04) * glareCore * active * lumaGuard;

  float edgeDist = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  float edgeRim = (1.0 - smoothstep(0.0, 0.022, edgeDist)) * clamp(tiltMag, 0.0, 1.0);
  color += mix(float3(0.09), cardGlow * 0.16, 0.40) * edgeRim * active;

  float3 excess = max(color - float3(0.86), float3(0.0));
  color = min(color, float3(0.86)) + excess / (float3(1.0) + excess * 2.4);
  color = clamp(color, 0.0, 1.0);
  return half4(color * alpha, alpha);
}
`;

let cachedEffect: SkRuntimeEffect | null = null;

export function getHoloRuntimeEffect(): SkRuntimeEffect | null {
  if (cachedEffect) return cachedEffect;
  cachedEffect = Skia.RuntimeEffect.Make(HOLO_SHADER_SOURCE);
  return cachedEffect;
}
