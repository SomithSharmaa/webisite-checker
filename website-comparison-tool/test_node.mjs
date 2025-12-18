import Vibrant from 'node-vibrant/node';
console.log('Node Import:', typeof Vibrant);
try {
    const v = new Vibrant('foo');
    console.log('Instance created');
} catch (e) {
    console.log('Constructor works (error expected for bad path)');
}
