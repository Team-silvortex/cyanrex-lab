import type { ReactNode } from "react";
import Brand from "./Brand";
import LanguageSwitcher from "./LanguageSwitcher";

export default function AuthHeader({ title, children }: { title: string; children?: ReactNode }) {
  return <>
    <div className="auth-header"><Brand /><LanguageSwitcher compact /></div>
    {children}
    <h1>{title}</h1>
  </>;
}
