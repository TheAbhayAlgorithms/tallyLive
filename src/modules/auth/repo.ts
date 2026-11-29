import { db } from "@/lib/db";

export interface AuthRepo {
  findUserByEmail(email: string): Promise<{
    id: string;
    name: string | null;
    email: string;
    createdAt: Date;
  } | null>;
  createUser(data: {
    name: string;
    email: string;
    passwordHash: string;
  }): Promise<{
    id: string;
    name: string | null;
    email: string;
    createdAt: Date;
  }>;
}

export const authRepo: AuthRepo = {
  async findUserByEmail(email) {
    return db.user.findUnique({
      where: { email },
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
      },
    });
  },

  async createUser(data) {
    return db.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: data.passwordHash,
      },
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
      },
    });
  },
};
