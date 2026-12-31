import { LOGIN_BOX_ID, LOGIN_HREF } from "@/lib/nav";

export function openLoginBox() {
  const target = document.getElementById(LOGIN_BOX_ID);
  if (!target) {
    window.location.assign(LOGIN_HREF);
    return;
  }
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  const email = target.querySelector("input");
  if (email instanceof HTMLInputElement) {
    email.focus();
  }
}
