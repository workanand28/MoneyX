"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  CircleDollarSign,
  Flag,
  Home,
  ReceiptText,
  Users,
  type LucideIcon,
} from "lucide-react";

const items = [
  { href: "/home", label: "Home", icon: Home },
  { href: "/bills", label: "Bills", icon: ReceiptText },
  { href: "/groups", label: "Groups", icon: Users },
  { href: "/goals", label: "Goals", icon: Flag },
  { href: "/summary", label: "Summary", icon: CircleDollarSign },
];

/** Inside the Link, so it responds the moment the tab is tapped. */
function NavItemBody({
  label,
  icon: Icon,
  active,
}: {
  label: string;
  icon: LucideIcon;
  active: boolean;
}) {
  const { pending } = useLinkStatus();
  const on = active || pending;
  return (
    <>
      <span
        aria-hidden="true"
        className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200 ${on ? "bg-accent text-accent-foreground" : ""}`}
      >
        <Icon
          className={pending ? "opacity-60" : ""}
          size={20}
          strokeWidth={on ? 2.2 : 1.7}
        />
      </span>
      <span className={on ? "font-semibold text-foreground" : ""}>{label}</span>
    </>
  );
}

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      className="glass-bar fixed inset-x-0 bottom-0 z-50 border-t border-border pb-[env(safe-area-inset-bottom)]"
      aria-label="Primary navigation"
    >
      <div className="mx-auto grid max-w-xl grid-cols-5">
        {items.map(({ href, label, icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className="pressable relative flex min-h-16 flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground"
            >
              <NavItemBody active={active} icon={icon} label={label} />
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
