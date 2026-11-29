import type { ProblemJson } from "@/lib/errors";

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly problem?: ProblemJson;

  constructor(message: string, status: number, code: string, problem?: ProblemJson) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.problem = problem;
  }
}

export async function apiFetch<TData, TMeta = undefined>(
  url: string,
  init?: RequestInit,
): Promise<{ data: TData; meta?: TMeta }> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!res.ok) {
    let problem: ProblemJson | undefined;
    try {
      problem = (await res.json()) as ProblemJson;
    } catch {
      // Non-JSON error body
    }

    throw new ApiClientError(
      problem?.detail ?? `Request failed with status ${res.status}`,
      res.status,
      problem?.code ?? "HTTP_ERROR",
      problem,
    );
  }

  return (await res.json()) as { data: TData; meta?: TMeta };
}
