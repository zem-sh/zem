import { cn } from "@/lib/utils";

type ClassicProps = Omit<React.ComponentProps<"span">, "children">;

function Classic({ className, ...props }: ClassicProps) {
  return (
    <>
      <style>{`
        @keyframes loading-ui-classic-fade {
          0% {
            opacity: 1;
          }

          100% {
            opacity: 0.25;
          }
        }
      `}</style>
      <span
        role="status"
        className={cn("box-border relative inline-flex items-center justify-center size-4", className)}
        {...props}
      >
        <span
          aria-hidden="true"
          className="relative block size-full"
        >
          {Array.from({ length: 12 }, (_, index) => (
            <span
              key={index}
              className="absolute top-1/2 left-1/2 block h-[12%] w-[28%] rounded-full bg-current"
              style={{
                transform: `translate(-50%, -50%) rotate(${index * 30}deg) translate(128%)`,
                animation:
                  "loading-ui-classic-fade var(--duration, 1.2s) linear infinite",
                animationDelay: `calc(var(--duration, 1.2s) / 12 * ${index - 12})`,
              }}
            />
          ))}
        </span>
        <span className="sr-only">Loading</span>
      </span>
    </>
  );
}

export { Classic };
