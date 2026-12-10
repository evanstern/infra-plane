import { Wordmark } from "~/components/ds/wordmark";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";

export function SignInCard() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <Wordmark className="text-[22px]" />
        </CardTitle>
        <CardDescription>Sign in to manage your infrastructure.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild className="w-full">
          <a href="/auth/sign-in">Sign in</a>
        </Button>
      </CardContent>
    </Card>
  );
}
