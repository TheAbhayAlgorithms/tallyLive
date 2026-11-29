import createClient from "openapi-fetch";
import type { paths } from "./api-client.generated";

export const apiClient = createClient<paths>({
  baseUrl: "",
  headers: {
    "Content-Type": "application/json",
  },
});

export type ApiPaths = paths;
