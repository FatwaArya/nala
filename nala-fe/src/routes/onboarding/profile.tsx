import { createFileRoute, Navigate } from '@tanstack/react-router'
import { Protected } from '../../hooks/use-auth-guard'

export const Route = createFileRoute('/onboarding/profile')({
  component: OnboardingProfileRedirect,
})

function OnboardingProfileRedirect() {
  return (
    <Protected>
      <Navigate to="/onboarding" />
    </Protected>
  )
}

