import { Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';

/**
 * Rolls a page image around a cylinder whose axis is the fold line.
 * Points past the fold are mapped back along the arc: the lower half of the
 * cylinder shows the page front, the upper half its back, and anything rolled
 * past the cylinder lies flat on top, back side up.
 */
const PAGE_CURL_SOURCE = `
uniform shader page;
uniform float2 size;
uniform float fold;
uniform float angle;
uniform float radius;
uniform float shadow;

const float PI = 3.14159265;

half4 backFace(half4 c, float light) {
  half3 sleeve = half3(0.075, 0.09, 0.13) * c.a;
  half3 rgb = mix(c.rgb, sleeve, 0.8) * half(mix(0.8, 1.35, light));
  return half4(rgb, c.a);
}

half4 castShadow(float d) {
  float falloff = 1.0 - smoothstep(0.0, radius * 1.6 + 1.0, d - radius);
  return half4(0.0, 0.0, 0.0, half(shadow * falloff * falloff));
}

half4 main(float2 xy) {
  if (radius < 0.5) {
    return page.eval(xy);
  }

  float2 dir = float2(cos(angle), sin(angle));
  float d = dot(xy - float2(fold, size.y * 0.5), dir);
  float2 axis = xy - dir * d;

  if (d > radius) {
    return castShadow(d);
  }

  if (d > 0.0) {
    float theta = asin(d / radius);
    float light = cos(theta);
    half4 front = page.eval(axis + dir * (theta * radius));
    front.rgb *= half(mix(0.45, 1.0, light));
    half4 back = backFace(page.eval(axis + dir * ((PI - theta) * radius)), light);
    half4 curl = back + front * (1.0 - back.a);
    return curl + castShadow(d) * (1.0 - curl.a);
  }

  half4 back = backFace(page.eval(axis + dir * (PI * radius - d)), 1.0);
  return back + page.eval(xy) * (1.0 - back.a);
}
`;

let effect: SkRuntimeEffect | null = null;

export function getPageCurlEffect(): SkRuntimeEffect {
  if (!effect) {
    effect = Skia.RuntimeEffect.Make(PAGE_CURL_SOURCE);
    if (!effect) throw new Error('Page curl shader failed to compile');
  }
  return effect;
}
