// jest.setup.js
import '@testing-library/jest-dom';
import 'whatwg-fetch';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.test', quiet: true });

// Mock matchMedia for Arco Design
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(), // deprecated
      removeListener: jest.fn(), // deprecated
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
}

// Mock ResizeObserver
if (typeof global !== 'undefined') {
    global.ResizeObserver = jest.fn().mockImplementation(() => ({
        observe: jest.fn(),
        unobserve: jest.fn(),
        disconnect: jest.fn(),
    }));
}

// The prompt files, read from disk as the app's own route serves them: the tools take every
// planner call's text from them.
{
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(process.cwd(), 'skills');
  const { primeSkills } = jest.requireActual('./utils/film/skills');
  primeSkills(fs.readdirSync(dir).filter((id) => fs.existsSync(path.join(dir, id, 'SKILL.md')))
    .map((id) => ({ id, name: id, description: '', models: [], tasks: [], text: fs.readFileSync(path.join(dir, id, 'SKILL.md'), 'utf8') })));
}
