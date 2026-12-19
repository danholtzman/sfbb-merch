import { redirect } from "next/navigation";
import { Brand } from "../../components/Brand";
import { LoginForm } from "../../features/auth/LoginForm";
import { pageSession } from "../../server/context";
export const dynamic = "force-dynamic";
export default async function LoginPage() {
  const session = await pageSession();
  if (session) redirect(session.actor.role === "admin" ? "/admin" : "/shop");
  return <main className="login-page">
    <section className="login-brand">
      <Brand light />
    </section>
    <section className="login-form-panel">
      <div className="login-form-wrap"><h1>Sign in</h1><LoginForm /></div>
    </section>
  </main>;
}
