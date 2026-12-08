import { z } from "zod";

export const categorySchema = z.object({
  name: z
    .string()
    .min(1, "El nombre es requerido")
    .max(30, "Máximo 30 caracteres"),
  emoji: z
    .string()
    .min(1, "El emoji es requerido")
    .max(10, "Emoji inválido"),
  color_bg: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color de fondo inválido"),
  color_text: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color de texto inválido"),
  /** Madre, para crear una subcategoría (sólo al crear; no se cambia después). */
  parent_id: z.string().uuid().nullable().optional(),
});

export type CategoryFormData = z.infer<typeof categorySchema>;
