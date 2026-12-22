module.exports = [
  {
    catalogId: '27',
    name: 'Offer Plan-Daily Withdrawal',
    price: 10,
    image: 'image/82-F2973-F-DD23-441-D-B355-3-A3950-ADA589.png'
  },
  {
    catalogId: '28',
    name: 'Product A - Daily Withdrawal',
    price: 285,
    image: 'image/03220ce1b229698e7fe1.jpg'
  },
  {
    catalogId: '29',
    name: 'Product B - Daily Withdrawal',
    price: 520,
    image: 'image/989e3ca902722b99d234.jpg'
  },
  {
    catalogId: '30',
    name: 'Product C - Daily Withdrawal',
    price: 1000,
    image: 'image/25d288937c243e1fc3a6.png'
  },
  {
    catalogId: '31',
    name: 'Product D - Daily Withdrawal',
    price: 1600,
    image: 'image/17f39d4215a18ce1eef8.jpg'
  },
  {
    catalogId: '32',
    name: 'Product E - Daily Withdrawal',
    price: 2200,
    image: 'image/ccd11c4143a8c66e022a.jpg'
  },
  {
    catalogId: '33',
    name: 'Product F - Daily Withdrawal',
    price: 3500,
    image: 'image/59b71dcb33a778178a27.jpg'
  },
  {
    catalogId: '34',
    name: 'Product F - Daily Withdrawal',
    price: 4735,
    image: 'image/fd167353bf650503078d.jpg'
  }
].map(product => ({
  ...product,
  category: 'plan',
  isActive: true,
  stock: 0,
  hasLimitedStock: false
}));
