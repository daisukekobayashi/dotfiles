const amounts = process.argv.slice(2).map(Number);
console.log(JSON.stringify({ total: amounts.reduce((sum, value) => sum + value, 0) }));
