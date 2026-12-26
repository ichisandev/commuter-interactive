// Full-scale meters around central Jakarta; north = -z.
export function project(lat: number, lon: number): { x: number; z: number } {
  return { x: (lon - 106.82) * 110540, z: -(lat + 6.2) * 111320 };
}
