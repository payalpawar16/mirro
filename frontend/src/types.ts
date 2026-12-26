export type Role = "OWNER" | "EDITOR" | "COMMENTER" | "VIEWER";

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
}
export interface BoardDto {
  id: string;
  workspaceId: string;
  title: string;
  role: Role;
}
export interface WorkspaceDto {
  id: string;
  name: string;
  role: Role;
}
export interface ShareLinkDto {
  token: string;
  role: Role;
  expiresAt: string | null;
  revoked: boolean;
}

export function canEdit(role: Role | undefined): boolean {
  return role === "OWNER" || role === "EDITOR";
}
