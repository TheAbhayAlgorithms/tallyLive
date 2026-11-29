import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  stages: [
    { duration: "15s", target: 500 },
    { duration: "30s", target: 2000 },
    { duration: "15s", target: 0 },
  ],
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";
const POLL_CODE = __ENV.POLL_CODE || "PL10001";

export default function sseLoadTest() {
  const res = http.get(`${BASE_URL}/api/v1/polls/${POLL_CODE}/stream`, {
    headers: { Accept: "text/event-stream" },
    timeout: "10s",
  });

  check(res, {
    "status is 200": (r) => r.status === 200,
  });

  sleep(1);
}
