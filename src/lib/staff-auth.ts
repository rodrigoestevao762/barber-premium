import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function requireStaffSession() {
  const session = await getServerSession(authOptions);
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session || (role !== "ADMIN" && role !== "BARBER")) {
    return null;
  }
  return session;
}
