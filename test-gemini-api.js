import { GoogleGenerativeAI } from '@google/generative-ai';
import dotenv from 'dotenv';

dotenv.config();

async function testGeminiAPI() {
    try {
        console.log('Testing Gemini API key...');
        console.log('API Key:', process.env.GEMINI_API_KEY ? `${process.env.GEMINI_API_KEY.substring(0, 10)}...` : 'NOT SET');
        
        if (!process.env.GEMINI_API_KEY) {
            console.error('❌ GEMINI_API_KEY is not set');
            return;
        }
        
        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
        
        console.log('Sending test request to Gemini API...');
        const result = await model.generateContent('Say hello');
        const response = await result.response;
        const text = response.text();
        
        console.log('✅ Gemini API is working!');
        console.log('Response:', text);
        
    } catch (error) {
        console.error('❌ Gemini API test failed:');
        console.error('Error:', error.message);
        console.error('Error details:', error);
    }
}

testGeminiAPI();