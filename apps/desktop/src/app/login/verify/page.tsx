import { Suspense } from "react";
import { LoginVerify } from "@/features/account/LoginVerify";

export default function LoginVerifyPage() {
  return (
    <Suspense fallback={null}>
      <LoginVerify />
    </Suspense>
  );
}

