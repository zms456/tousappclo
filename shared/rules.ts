export const PLANS = {
  GRATIS: { price: 0, products: 30, bookingsPerMonth: 15, branches: 1, sellersPerBranch: 0, staffBookings: false },
  STARTER: { price: 15000, products: Infinity, bookingsPerMonth: Infinity, branches: 1, sellersPerBranch: 0, staffBookings: false },
  PREMIUM: { price: 30000, products: Infinity, bookingsPerMonth: Infinity, branches: 5, sellersPerBranch: 5, staffBookings: true },
} as const;

export function promotionPrice(days: number): number {
  if (!Number.isInteger(days) || days < 1 || days > 45) throw new RangeError('Los días van de 1 a 45');
  const total = days * 400;
  return days >= 7 ? (total * 90) / 100 : total;
}

export type OrderStatus = 'PENDIENTE' | 'EN_PROCESO' | 'ENTREGADO' | 'CANCELADO';
export type AppointmentStatus = 'AGENDADO' | 'TERMINADO' | 'CANCELADO' | 'NO_ASISTIO';

export const ORDER_NEXT: Record<OrderStatus, OrderStatus[]> = {
  PENDIENTE: ['EN_PROCESO', 'CANCELADO'],
  EN_PROCESO: ['ENTREGADO', 'CANCELADO'],
  ENTREGADO: [],
  CANCELADO: [],
};
export const APPOINTMENT_NEXT: Record<AppointmentStatus, AppointmentStatus[]> = {
  AGENDADO: ['TERMINADO', 'CANCELADO', 'NO_ASISTIO'],
  TERMINADO: [],
  CANCELADO: [],
  NO_ASISTIO: [],
};

export const buyerCanCancelOrder = (s: OrderStatus) => s === 'PENDIENTE';
export const buyerCanChangeAppointment = (s: AppointmentStatus, start: Date, now = new Date()) =>
  s === 'AGENDADO' && start.getTime() - now.getTime() >= 3 * 3600_000;

export function totalWithCoupon(items: { productId: string; price: number; qty: number }[], percent = 0, productIds: string[] = []) {
  const cents = items.reduce((sum, i) => {
    const line = Math.round(i.price * 100) * i.qty;
    return sum + (productIds.includes(i.productId) ? Math.round((line * (100 - percent)) / 100) : line);
  }, 0);
  return cents / 100;
}
