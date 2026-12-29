function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const databaseUrl = () => required("DATABASE_URL");

export function sessionSecret(): string {
  const secret = required("SESSION_SECRET");
  if (secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return secret;
}

export const port = Number(process.env.PORT ?? 8080);
export const timeZone = process.env.CLINIC_TIME_ZONE ?? "America/New_York";
