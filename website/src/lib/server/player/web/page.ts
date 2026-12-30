import { configuredProviders } from '../providers';
import { signUpsOpen } from './request';

// what /beta/criar and /beta/entrar need before anyone types anything
export const accountPage = async () => ({ open: await signUpsOpen(), providers: configuredProviders() });
