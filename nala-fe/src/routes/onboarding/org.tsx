import { createFileRoute, Navigate } from '@tanstack/react-router'
import { Protected } from '../../hooks/use-auth-guard'

export const Route = createFileRoute('/onboarding/org')({
  component: OnboardingOrgRedirect,
})

function OnboardingOrgRedirect() {
  return (
    <Protected>
      <Navigate to="/onboarding" />
    </Protected>
  )
}


