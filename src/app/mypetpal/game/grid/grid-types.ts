/** A point in grid space: 1 unit = half a tile, u runs down-right on screen, v down-left. */
export interface GridPoint {
  u: number;
  v: number;
}

/** [u0, v0, u1, v1]. Wall edges are boxes with zero width along one axis. */
export type GridBox = [number, number, number, number];

/** The way an item faces on screen, in clockwise order. */
export const ROTATIONS = ['SE', 'SW', 'NW', 'NE'] as const;
export type Rotation = (typeof ROTATIONS)[number];

/** A piece of a sprite that is depth-sorted on its own. */
export interface SpritePart {
  /** Frame in the source image, in image px. */
  x: number;
  w: number;
  /** Where that frame sits inside the full sprite, in image px. */
  dx: number;
  /** The cell or edge that decides this piece's draw order, from the footprint centre. */
  box: GridBox;
}

export interface DecorView {
  size: [number, number];
  /** The footprint centre in the image, in image px. */
  origin: [number, number];
  /** Footprint in cells; walls are 0 wide across their edge. */
  span: [number, number];
  /** Occupied cells (or edges, for walls), from the footprint centre. */
  cells: GridBox[];
  /** What pets bump into, from the footprint centre. */
  solid: GridBox[];
  parts: SpritePart[];
  /** The parts live in a separate `.layers.png` sheet. */
  layered?: boolean;
}

export interface DecorSpec {
  name: string;
  category: string;
  /** Drawn on the floor, under pets. */
  flat: boolean;
  /** Lives on cell edges rather than in cells. */
  wall: boolean;
  /** The ways it can face, in turning order. Walls have two, everything else four. */
  rotations: readonly Rotation[];
  /** One for each of `rotations`. */
  views: Partial<Record<Rotation, DecorView>>;
}

/** How a sprite of the pre-grid game maps onto the new art. */
export type LegacyArt = Record<
  'SE' | 'SW',
  { rotation: Rotation; offset: [number, number] }
>;

export interface Placement extends GridPoint {
  decorId: string;
  rotation: Rotation;
}

/** A bed with pets tucked in, drawn instead of the empty bed. */
export interface BedView {
  size: [number, number];
  origin: [number, number];
  parts: SpritePart[];
  /** Where a pet on each pillow "stands", from the footprint centre. */
  pillows: Array<[number, number]>;
  /** Where each head is drawn, in world px from the footprint centre. */
  heads: Array<[number, number]>;
}

export interface BedSpec {
  name: string;
  views: Record<Rotation, BedView>;
}
