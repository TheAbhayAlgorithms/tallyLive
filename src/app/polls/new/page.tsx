import { redirect } from "next/navigation";
import { features } from "@/config/features";
import { auth } from "@/lib/auth";
import { CreatePollForm } from "@/modules/polls/components/CreatePollForm";

export default async function NewPollPage() {
  if (!features.anonymousPollCreation) {
    const session = await auth();
    if (!session?.user) {
      redirect("/signin");
    }
  }

  return (
    <div className="py-4">
      <CreatePollForm />
    </div>
  );
}
