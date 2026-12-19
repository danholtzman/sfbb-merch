import { redirect } from "next/navigation";
import { Brand } from "../../components/Brand";
import { LoginForm } from "../../features/auth/LoginForm";
import { pageSession } from "../../server/context";
export const dynamic = "force-dynamic";
export default async function LoginPage() {
  const session = await pageSession();
  if (session) redirect(session.actor.role === "admin" ? "/admin" : "/shop");
  return <main className="login-page">
    <section className="login-card">
      <Brand />
      <h1>Sign in</h1>
      <LoginForm />
    </section>
  </main>;
}
