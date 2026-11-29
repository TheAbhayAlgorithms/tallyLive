import { customAlphabet, nanoid } from "nanoid";

const slugAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const generateSlug = customAlphabet(slugAlphabet, 8);

export function createId(size = 21): string {
  return nanoid(size);
}

export function createSlug(): string {
  return generateSlug();
}
