import type { JSONContent } from "@tiptap/core";
export type Notebook = { id: string; parentId: string | null; title: string; position: number; count: number };

export type Note = {
  id: string;
  notebookId: string | null;
  pointId: string | null;
  pointTitle: string | null;
  title: string;
  body: JSONContent;
  plainText: string;
  tags: string[];
  pinned: boolean;
  favorite: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};
export type NoteCard = Omit<Note, "body" | "plainText"> & { preview: string };
export type NoteVersion = { revision: number; source: string; createdAt: string; snapshot: Note };
export type NoteAsset = { id: string; name: string; mime: string; size: number };
export type NotePage = { note: Note; versions: NoteVersion[]; assets: NoteAsset[] };
export type NoteSnapshot = {
  notebooks: Notebook[];
  notes: NoteCard[];
  total: number;
  page: number;
  counts: { all: number; linked: number; standalone: number; favorite: number; trash: number; unfiled: number };
  tags: { tag: string; count: number }[];
};
export const emptyNoteBody: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };
