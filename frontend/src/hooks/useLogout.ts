import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { auth } from "@/api/client"

// Ends the session, drops all cached server state for the previous user and
// returns to the public landing page.
export function useLogout() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  return useMutation({
    mutationFn: auth.logout,
    onSettled: () => {
      queryClient.clear()
      navigate("/", { replace: true })
    },
  })
}
