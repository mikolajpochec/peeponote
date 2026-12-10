import { expect, test } from 'bun:test'
import { fitInside } from './pictureAspect'

test('a picture of the same shape fills the box', () => {
  expect(fitInside({ w: 200, h: 100 }, { w: 1000, h: 500 })).toEqual({ width: 200, height: 100 })
})

test('a wider picture takes the full width', () => {
  expect(fitInside({ w: 200, h: 200 }, { w: 400, h: 100 })).toEqual({ width: 200, height: 50 })
})

test('a taller picture takes the full height', () => {
  expect(fitInside({ w: 200, h: 200 }, { w: 100, h: 400 })).toEqual({ width: 50, height: 200 })
})

test('a small picture grows to the box', () => {
  expect(fitInside({ w: 160, h: 80 }, { w: 16, h: 16 })).toEqual({ width: 80, height: 80 })
})

test('a picture without a size fills the box', () => {
  expect(fitInside({ w: 200, h: 100 }, { w: 0, h: 0 })).toEqual({ width: 200, height: 100 })
})
