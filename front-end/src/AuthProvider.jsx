import { AuthContext } from "./AuthContext";
import { useSession } from "./useSession";

export default function AuthProvider({ children }) {
  const auth = useSession();
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}
