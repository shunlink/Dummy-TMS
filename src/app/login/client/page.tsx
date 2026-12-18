"use client";

import Link from "next/link";
import PortalRoleLoginPage from "@/components/auth/portal-role-login-page";
import { APP_NAME } from "@/lib/app-brand";

export default function ClientLoginPage() {
  return (
    <PortalRoleLoginPage
      variant="client"
      iconClassName="bg-[#FFF4D6] text-[#B45309]"
      title="Signin"
      subtitle={`Access your ${APP_NAME} workspace.`}
      supportFooter={
        <p className="text-center text-sm text-slate-500 pt-2">
          Need help?{" "}
          <Link href="/welcome" className="font-bold text-blue-600 hover:underline">
            Contact Support
          </Link>
        </p>
      }
    />
  );
}
