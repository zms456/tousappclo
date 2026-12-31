import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from './csv';

test('CSV con punto y coma, comillas y BOM', () => {
  assert.deepEqual(parseCsv('\uFEFFnombre;precio;tipo\r\n"Pan; ""casero""";1500,50;producto\r\n'), [
    ['nombre', 'precio', 'tipo'],
    ['Pan; "casero"', '1500,50', 'producto'],
  ]);
});
