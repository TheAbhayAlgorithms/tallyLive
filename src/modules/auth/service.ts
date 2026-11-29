import { ConflictError } from "@/lib/errors";
import { hashPassword } from "@/lib/auth";
import { authRepo, type AuthRepo } from "./repo";
import { registerUserSchema, type RegisterUserInput, type UserProfile } from "./schema";

export function createAuthService(repo: AuthRepo = authRepo) {
  return {
    async register(rawInput: unknown): Promise<UserProfile> {
      const input: RegisterUserInput = registerUserSchema.parse(rawInput);
      const normalizedEmail = input.email.toLowerCase();

      const existing = await repo.findUserByEmail(normalizedEmail);
      if (existing) {
        throw new ConflictError("An account with this email already exists", "EMAIL_EXISTS");
      }

      const passwordHash = hashPassword(input.password);
      const created = await repo.createUser({
        name: input.name,
        email: normalizedEmail,
        passwordHash,
      });

      return {
        id: created.id,
        name: created.name,
        email: created.email,
        createdAt: created.createdAt.toISOString(),
      };
    },
  };
}

export const authService = createAuthService();
