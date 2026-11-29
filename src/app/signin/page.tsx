import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { AuthForm } from "@/modules/auth/components/AuthForm";

export default async function SignInPage() {
  const session = await auth();
  if (session?.user) {
    redirect("/dashboard");
  }

  return (
    <div className="py-8">
      <AuthForm />
    </div>
  );
}
