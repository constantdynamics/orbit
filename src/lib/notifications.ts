// Push notifications helper (#21)

export async function requestNotificationPermission(): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  const result = await Notification.requestPermission();
  return result === "granted";
}

export function isNotificationSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (!isNotificationSupported()) return "unsupported";
  return Notification.permission;
}

// The app icon that actually ships (public/icon.svg), prefixed with the
// GitHub Pages basePath — /orbit-icon.png never existed.
const APP_ICON = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/icon.svg`;

export function sendNotification(title: string, body: string, icon?: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  const notification = new Notification(title, {
    body,
    icon: icon || APP_ICON,
    badge: APP_ICON,
    tag: `orbit-${Date.now()}`,
  });

  notification.onclick = () => {
    window.focus();
    notification.close();
  };

  // Auto-close after 10 seconds
  setTimeout(() => notification.close(), 10000);
}

// Schedule a notification at a specific time
export function scheduleNotification(
  title: string,
  body: string,
  scheduledTime: string, // "HH:mm" format
  icon?: string
): ReturnType<typeof setTimeout> | null {
  const now = new Date();
  const [hours, minutes] = scheduledTime.split(":").map(Number);
  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);

  // If the time has already passed today, don't schedule
  if (target.getTime() <= now.getTime()) return null;

  const delay = target.getTime() - now.getTime();
  return setTimeout(() => {
    sendNotification(title, body, icon);
  }, delay);
}

// Schedule habit reminders based on habits with reminder_time
export function scheduleHabitReminders(
  habits: { name: string; icon: string; reminder_time: string | null }[]
): (() => void) {
  const timers: ReturnType<typeof setTimeout>[] = [];

  for (const habit of habits) {
    if (!habit.reminder_time) continue;
    const timer = scheduleNotification(
      `${habit.icon} ${habit.name}`,
      `Tijd voor je gewoonte: ${habit.name}`,
      habit.reminder_time
    );
    if (timer) timers.push(timer);
  }

  // Return cleanup function
  return () => {
    timers.forEach((t) => clearTimeout(t));
  };
}
