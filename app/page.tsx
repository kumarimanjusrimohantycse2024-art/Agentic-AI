import {chatGPTSignInPath} from './chatgpt-auth';
import {getAuthMode,getPageUser} from '@/lib/auth';
import Workspace from './workspace';
export const dynamic='force-dynamic';
export default async function Page(){const authMode=getAuthMode(),user=await getPageUser();const signIn=authMode==='chatgpt-hosted'?chatGPTSignInPath('/'): '/auth';return <Workspace user={user?{name:user.displayName,email:user.email}:null} signIn={signIn} authMode={authMode} />;}
