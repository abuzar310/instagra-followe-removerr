import { jobResponse, startJob } from "@/lib/jobs";

/** POST: open the app's browser window and wait until you are logged in to Instagram. */
export async function POST() {
  return jobResponse(startJob("login"));
}
