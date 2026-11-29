import * as React from "react"
import { useLocation } from "wouter"
import { useQueryClient } from "@tanstack/react-query"
import { useGetMe, getGetMeQueryKey } from "@workspace/api-client-react"
import { Skeleton } from "@/components/ui/skeleton"
import { Button } from "@/components/ui/button"

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { data: user, isLoading, isError, error, refetch } = useGetMe({
    query: { queryKey: getGetMeQueryKey(), retry: false },
  })
  const [, navigate] = useLocation()
  const queryClient = useQueryClient()
  const unauthorized = isError && error?.status === 401

  // 단 한 번만 /login으로 이동하도록 ref로 guard
  const redirectedRef = React.useRef(false)

  React.useEffect(() => {
    if (unauthorized && !redirectedRef.current) {
      redirectedRef.current = true
      // 캐시된 user 데이터를 제거 → LoginPage에서 stale 캐시로 인한 재리다이렉트 방지
      queryClient.removeQueries({ queryKey: getGetMeQueryKey() })
      navigate("/login")
    }
  }, [unauthorized, navigate, queryClient])

  // isError가 해소되면 다시 이동 가능하도록 reset
  React.useEffect(() => {
    if (!isError) redirectedRef.current = false
  }, [isError])

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="space-y-4 text-center">
          <Skeleton className="h-12 w-12 rounded-full mx-auto" />
          <div className="text-muted-foreground">인증 확인 중…</div>
        </div>
      </div>
    )
  }

  if (isError && !unauthorized) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background" role="alert">
        <p>서버에 연결할 수 없습니다. API 서버와 프록시 설정을 확인해주세요.</p>
        <Button onClick={() => refetch()}>다시 시도</Button>
      </div>
    )
  }
  if (!user) return null
  return <>{children}</>
}
