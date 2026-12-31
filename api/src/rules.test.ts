import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promotionPrice, buyerCanChangeAppointment, totalWithCoupon } from '../../shared/rules';

test('precio de destacados', () => {
  assert.equal(promotionPrice(6), 2400);
  assert.equal(promotionPrice(7), 2520);
  assert.equal(promotionPrice(45), 16200);
  assert.throws(() => promotionPrice(46));
});
test('cambio de turno hasta 3 horas antes', () => {
  const now = new Date('2027-01-01T10:00:00Z');
  assert.equal(buyerCanChangeAppointment('AGENDADO', new Date('2027-01-01T13:00:00Z'), now), true);
  assert.equal(buyerCanChangeAppointment('AGENDADO', new Date('2027-01-01T12:59:00Z'), now), false);
});

test('cupón solo sobre los productos elegidos', () => {
  const items = [{ productId: 'a', price: 1000, qty: 2 }, { productId: 'b', price: 500.5, qty: 1 }];
  assert.equal(totalWithCoupon(items, 10, ['a']), 2300.5);
});
