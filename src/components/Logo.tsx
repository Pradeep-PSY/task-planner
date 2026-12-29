import logoMark from '../assets/logo-mark.svg';

interface LogoProps {
  variant: 'mark' | 'full';
  onClick?: () => void;
}

export default function Logo({ variant, onClick }: LogoProps) {
  return (
    <a
      className="brand-logo"
      href="#"
      onClick={(event) => {
        event.preventDefault();
        onClick?.();
      }}
      aria-label="Task Planner, home"
    >
      <img className="brand-logo__mark" src={logoMark} alt="" width="32" height="32" />
      {variant === 'full' && <span className="brand-logo__wordmark">Task Planner</span>}
    </a>
  );
}
