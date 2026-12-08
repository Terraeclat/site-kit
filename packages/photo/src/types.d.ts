// Shapes used across @site-kit/photo. Spec: 26PTU/MW-MOBA-Web/outputs/spec/2026-12-04_MW_spec_t11-photo-tool.md
export type Ratio = `${number}:${number}`;

export interface Slot {
  /** Cloudinary public ID, e.g. "moba/slots/product-mortadella-main". Must start with "<site>/slots/". */
  id: string;
  label: string;
  /** Page path the slot appears on, e.g. "/products/". */
  page: string;
  /** Display box ratio. The photo is fitted inside it and padded, never cropped. */
  ratio: Ratio;
  required?: boolean;
}

export interface SlotsFile { site: string; slots: Slot[] }

export interface PhotoUrlOptions {
  w?: number;
  ratio?: Ratio | string;
  /** Pad colour (Cloudinary b_ value). Default "white" (never crop, add white space). */
  background?: string;
  quality?: string | number;
  /** Escape hatch for decorative backgrounds only. Default false. */
  allowCrop?: boolean;
}

export interface HistEntry { sourceId: string; assignedAt: string; assignedBy: string }

export interface SlotState {
  sourceId: string;
  assignedAt: string; // ISO time
  assignedBy: string;
  /** updatedAt of the library item when it was assigned; newer item = "update available". */
  sourceVer?: string;
  /** Previous assignments, newest first, max 20. */
  hist: HistEntry[];
}

export interface LibraryItem {
  id: string; // <site>/library/<name>
  thumb: string;
  full: string;
  tags: string[];
  ctx: Record<string, string>; // source, source_id, source_updated, source_url, caption, phash
  updatedAt: string;
  local?: boolean; // local store: file present on disk
}

export interface Store {
  readonly kind: "cloudinary" | "local";
  readonly site: string;
  listLibrary(o?: { tag?: string; q?: string; limit?: number; cursor?: string }): Promise<{ items: LibraryItem[]; next?: string }>;
  getItem(id: string): Promise<LibraryItem | null>;
  putItem(o: { id: string; bytes?: Uint8Array; url?: string; filename?: string; tags?: string[]; ctx?: Record<string, string>; updatedAt?: string }): Promise<LibraryItem>;
  itemBytes(id: string): Promise<Uint8Array>;
  listSlotStates(): Promise<Record<string, SlotState>>;
  assign(slotId: string, sourceId: string, o: { by: string; at?: string; hist?: HistEntry[]; sourceVer?: string }): Promise<SlotState>;
  undo(slotId: string, o: { by: string }): Promise<SlotState | null>;
  /** Studio: store a finished story PNG, return its URL. */
  putRender(publicId: string, bytes: Uint8Array): Promise<string>;
}
