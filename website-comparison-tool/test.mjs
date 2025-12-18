import Vibrant from 'node-vibrant';
console.log('Default Import:', Vibrant);
try {
    console.log('Named Import:', typeof Vibrant.from);
} catch (e) { }
