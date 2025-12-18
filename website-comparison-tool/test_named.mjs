import * as All from 'node-vibrant/node';
console.log('All exports:', Object.keys(All));
try {
    import { Vibrant } from 'node-vibrant/node';
    console.log('Named Import Success');
} catch (e) {
    console.log('Named Import Failed');
}
