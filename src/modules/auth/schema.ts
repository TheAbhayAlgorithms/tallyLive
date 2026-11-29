import { z } from "zod";

export const registerUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80, "Name must be 80 characters or fewer"),
  email: z.string().trim().email("Must be a valid email address").max(255),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be 128 characters or fewer"),
});

export type RegisterUserInput = z.infer<typeof registerUserSchema>;

export const userProfileSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  email: z.string().email(),
  createdAt: z.string(),
});

export type UserProfile = z.infer<typeof userProfileSchema>;
