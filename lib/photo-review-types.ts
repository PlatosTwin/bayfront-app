// Only the organizer dashboard receives these coordinates, in original JPEG pixels.
export type ReviewPhoto = {
  entry: string;
  label: string;
  position: number;
  day: string;
  publicId: string;
  reviewed: boolean;
  circles: [number, number, number][];
  blurred: boolean;
};
