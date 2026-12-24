import Brand from "./Brand";
import LanguageSwitcher from "./LanguageSwitcher";

export default function AuthHeader({ title }: { title: string }) {
  return <>
    <div className="auth-header"><Brand /><LanguageSwitcher compact /></div>
    <h1>{title}</h1>
  </>;
}
