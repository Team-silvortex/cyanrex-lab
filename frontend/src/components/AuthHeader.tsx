import Brand from "./Brand";
import LanguageSwitcher from "./LanguageSwitcher";

export function AuthBrand() {
  return <div className="auth-header"><Brand /><LanguageSwitcher compact /></div>;
}

export default function AuthHeader({ title }: { title: string }) {
  return <>
    <AuthBrand />
    <h1>{title}</h1>
  </>;
}
