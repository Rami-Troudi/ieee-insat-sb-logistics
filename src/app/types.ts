import type { EquipmentItem } from "@/components/equipment/EquipmentCard";
import type { AuthMode } from "@/components/auth/BorrowerAuthModal";
import type { DamageDTO, ReservationDTO } from "@/shared/contracts";

export type OpenAuth = (mode: AuthMode, title?: string) => void;
export type Role = "USER" | "BOARD" | "SUPERADMIN";
export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  disabledAt?: number | null;
};
export type Item = EquipmentItem;
export type Reservation = ReservationDTO;
export type InventoryItem = Item & {
  active: boolean;
  assets: Array<{
    id: string;
    assetCode: string;
    qrUrl: string;
    serialNumber: string | null;
    state: string;
    active: boolean;
    damage: DamageDTO | null;
  }>;
};

export function roleLabel(role: Role) {
  return role === "SUPERADMIN" ? "Superadmin" : role === "BOARD" ? "Board Member" : "Member";
}
